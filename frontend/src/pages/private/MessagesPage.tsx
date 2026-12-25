import ChatMessageText from "../../components/ChatMessageText";
import FounderWelcomeMessage from "../../components/FounderWelcomeMessage";
import MessageDeliveryStatus from "../../components/MessageDeliveryStatus";
import { useChatViewport } from "../../hooks/useChatViewport";
import VoiceMessagePlayer from "../../components/VoiceMessagePlayer";
import ChatMessageAttachment from "../../components/ChatMessageAttachment";
import { createChatWarmup } from "../../lib/chatWarmup";
import { fetchChatHistory, conversationHistoryVersion } from "../../lib/chatHistory";
import { readChatCache, writeChatCache, mergeChatMessages, savedChatHistory } from "../../lib/chatCache";
import { ensureVoicePermission, voiceRecordingError } from "../../lib/voiceRecording";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type FormEvent, type MouseEvent, type TouchEvent } from "react";
import { createPortal, flushSync } from "react-dom";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { isAxiosError } from "axios";
import ArrowBackOutlinedIcon from "@mui/icons-material/ArrowBackOutlined";
import AddOutlinedIcon from "@mui/icons-material/AddOutlined";
import AttachFileOutlinedIcon from "@mui/icons-material/AttachFileOutlined";
import KeyboardArrowDownOutlinedIcon from "@mui/icons-material/KeyboardArrowDownOutlined";
import MicNoneOutlinedIcon from "@mui/icons-material/MicNoneOutlined";
import MoreVertOutlinedIcon from "@mui/icons-material/MoreVertOutlined";
import FullscreenOutlinedIcon from "@mui/icons-material/FullscreenOutlined";
import FlagOutlinedIcon from "@mui/icons-material/FlagOutlined";
import GroupAddOutlinedIcon from "@mui/icons-material/GroupAddOutlined";
import ImageOutlinedIcon from "@mui/icons-material/ImageOutlined";
import ReplyOutlinedIcon from "@mui/icons-material/ReplyOutlined";
import SendOutlinedIcon from "@mui/icons-material/SendOutlined";
import SentimentSatisfiedAltOutlinedIcon from "@mui/icons-material/SentimentSatisfiedAltOutlined";
import ShareOutlinedIcon from "@mui/icons-material/ShareOutlined";
import SearchOutlinedIcon from "@mui/icons-material/SearchOutlined";
import CloseOutlinedIcon from "@mui/icons-material/CloseOutlined";
import { axiosClient } from "../../lib/axiosClient";
import { useAuthContext } from "../../contexts/AuthContext";
import type { ChatMessage, Conversation } from "../../types/marketplace";
import TrustBadge from "../../components/TrustBadge";
import PrivateSkeleton from "../../components/PrivateSkeleton";
import VoiceNoteComposer from "../../components/VoiceNoteComposer";
import ChatAttachmentSheet from "../../components/ChatAttachmentSheet";
import { VoiceRecordingClock } from "../../lib/voiceRecordingClock";
import { isFounderWelcomeMessage } from "../../lib/founderWelcome";
import UserAvatarFrame, { type AvatarFrameId } from "../../components/UserAvatarFrame";
import NewGroupSheet from "../../components/NewGroupSheet";
import GroupInfoSheet from "../../components/GroupInfoSheet";
import "./MessagesInbox.css";

type RichConversation = Conversation & {
  lastMessageId?: string;
  profileImage?: string;
  avatarFrame?: AvatarFrameId | null;
  online?: boolean;
  displayTime?: string;
  contextType?: "jobs" | "marketplace" | "group";
  groupId?: string;
  groupName?: string;
  memberCount?: number;
  participants?: string[];
  unreadCount?: number;
};

type InboxFilter = "all" | "store" | "jobs" | "unread" | "drafts" | "archived";
type MessagingPreferences = {
  privacy: "everyone" | "nobody";
  readReceipts: boolean;
  onlineStatus: boolean;
  notifications: boolean;
  awayMessage: { enabled: boolean; startAt: string; endAt: string; message: string };
};
type ComposeUser = { uid: string; displayName: string; avatar?: string; allowContact?: boolean };

type VoicePreview = {
  blob: Blob;
  url: string;
  mimeType: string;
  durationSeconds: number;
};

type PendingPhoto = {
  file: File;
  url: string;
  dataUrl: string;
};

type ImagePreview = {
  src: string;
  caption?: string;
  message: ChatMessage;
};

const getConversationName = (conversation: RichConversation, currentUserId?: string) =>
  conversation.participantName || (conversation.sellerId === currentUserId ? conversation.buyerName : conversation.sellerName) || "SMAJ user";

const getConversationRoleLabel = (conversation: RichConversation, currentUserId?: string) =>
  conversation.contextType === "group"
    ? (conversation.memberCount ? `${conversation.memberCount} members` : "Group")
    : (conversation.sellerId === currentUserId ? "Buyer" : "Seller");

const getSenderColorIndex = (senderId: string) => {
  let hash = 0;
  for (let i = 0; i < senderId.length; i += 1) hash = (hash * 31 + senderId.charCodeAt(i)) >>> 0;
  return hash % 6;
};

const getConversationMeta = (conversation: RichConversation, currentUserId?: string) =>
  [
    getConversationRoleLabel(conversation, currentUserId),
    conversation.lastMessage || "No messages yet",
    conversation.productTitle,
  ].filter(Boolean).join(" · ");

const isPresenceOnline = (conversation: RichConversation, now: number) => Boolean(conversation.online && conversation.presenceExpiresAt && new Date(conversation.presenceExpiresAt).getTime() > now);

const formatPresenceLastSeen = (conversation: RichConversation, now: number) => {
  if (isPresenceOnline(conversation, now)) return "Online";
  const value = conversation.lastSeenAt;
  if (!value) return "Offline";
  const then = new Date(value).getTime();
  if (!Number.isFinite(then)) return "Offline";
  if (now - then < 60000) return "Last seen just now";
  const diffMinutes = Math.max(1, Math.floor((now - then) / 60000));
  if (diffMinutes < 60) return `Last seen ${diffMinutes}m ago`;
  const diffHours = Math.round(diffMinutes / 60);
  if (diffHours < 24) return `Last seen ${diffHours}h ago`;
  return `Last seen ${new Date(value).toLocaleDateString()}`;
};

const toDateTimeInput = (value: string) => {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const local = new Date(date.getTime() - date.getTimezoneOffset() * 60000);
  return local.toISOString().slice(0, 16);
};
const fromDateTimeInput = (value: string) => value ? new Date(value).toISOString() : "";

const blobToDataUrl = (blob: Blob) => new Promise<string>((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result || ""));
  reader.onerror = () => reject(reader.error);
  reader.readAsDataURL(blob);
});

const EMPTY_CHAT_MESSAGES: ChatMessage[] = [];
const CHAT_EMOJIS = [
  "👍", "👎", "❤️", "🧡", "💛", "💚", "💙", "💜",
  "😊", "😁", "😂", "🤣", "😍", "🥰", "😘", "😎",
  "🤩", "🥳", "😇", "🙂", "😉", "😌", "🤔", "😮",
  "😢", "😭", "😤", "😡", "🙏", "👏", "🙌", "🤝",
  "👋", "👌", "✌️", "🤞", "💪", "🔥", "✨", "🎉",
  "🎊", "💯", "✅", "⭐", "💎", "🛒", "📦", "🚀",
];
const QUICK_REACTIONS = ["👍", "❤️", "😂", "😮", "😢", "🙏"];
const MAX_CHAT_IMAGE_BYTES = 2 * 1024 * 1024;
const MAX_CHAT_VIDEO_BYTES = 50 * 1024 * 1024;
const MAX_CHAT_VIDEO_SECONDS = 120;
const MAX_CHAT_DOCUMENT_BYTES = 3 * 1024 * 1024;
const DEFAULT_MESSAGING_PREFERENCES: MessagingPreferences = {
  privacy: "everyone",
  readReceipts: true,
  onlineStatus: true,
  notifications: true,
  awayMessage: { enabled: false, startAt: "", endAt: "", message: "" },
};

const MessagesPageContent = () => {
  const { user } = useAuthContext();
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const [conversations, setConversations] = useState<RichConversation[]>(() => readChatCache(user?.uid, "inbox", []));
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loadingConversations, setLoadingConversations] = useState(() => !readChatCache<RichConversation[]>(user?.uid, "inbox", []).length);
  const [connectionState, setConnectionState] = useState(navigator.onLine ? "syncing" : "offline");
  const [loadingMessages, setLoadingMessages] = useState(false);
  const [text, setText] = useState("");
  const [composerExpanded, setComposerExpanded] = useState(false);
  const [conversationSearch, setConversationSearch] = useState("");
  const [showScrollBottom, setShowScrollBottom] = useState(false);
  const [recording, setRecording] = useState(false);
  const [recordingPaused, setRecordingPaused] = useState(false);
  const recordingClockRef = useRef<VoiceRecordingClock | null>(null);
  const sendAfterStopRef = useRef(false);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [voicePreview, setVoicePreview] = useState<VoicePreview | null>(null);
  const [pendingPhoto, setPendingPhoto] = useState<PendingPhoto | null>(null);
  const [pendingPhotoCaption, setPendingPhotoCaption] = useState("");
  const [imagePreview, setImagePreview] = useState<ImagePreview | null>(null);
  const [imagePreviewFullscreen, setImagePreviewFullscreen] = useState(false);
  const [voiceError, setVoiceError] = useState("");
  const [historyError, setHistoryError] = useState("");
  const [inboxError, setInboxError] = useState(false);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [attachOpen, setAttachOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const [reportReason, setReportReason] = useState("Spam or scam");
  const [inboxFilter, setInboxFilter] = useState<InboxFilter>("all");
  const [headerMenuOpen, setHeaderMenuOpen] = useState(false);
  const [composeOpen, setComposeOpen] = useState(false);
  const [newGroupOpen, setNewGroupOpen] = useState(false);
  const [groupInfoOpen, setGroupInfoOpen] = useState(false);
  const [composeSearch, setComposeSearch] = useState("");
  const [composeUsers, setComposeUsers] = useState<ComposeUser[]>([]);
  const [composeLoading, setComposeLoading] = useState(false);
  const [composeError, setComposeError] = useState("");
  const [manageConversations, setManageConversations] = useState(false);
  const [messagingSheet, setMessagingSheet] = useState<"away" | "settings" | null>(null);
  const [messagingPreferences, setMessagingPreferences] = useState(DEFAULT_MESSAGING_PREFERENCES);
  const [messagingPreferencesLoaded, setMessagingPreferencesLoaded] = useState(false);
  const [loadingMessagingPreferences, setLoadingMessagingPreferences] = useState(false);
  const [savingMessagingPreferences, setSavingMessagingPreferences] = useState(false);
  const [messagingPreferencesError, setMessagingPreferencesError] = useState("");
  const [messagingPreferencesNotice, setMessagingPreferencesNotice] = useState("");
  const [draftVersion, setDraftVersion] = useState(0);
  const [sendingVoice, setSendingVoice] = useState(false);
  const [sendingAttachment, setSendingAttachment] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<ChatMessage | null>(null);
  const [menuMessageId, setMenuMessageId] = useState<string | null>(null);
  const [reactionPickerMessageId, setReactionPickerMessageId] = useState<string | null>(null);
  const [replyTarget, setReplyTarget] = useState<ChatMessage | null>(null);
  const [editTarget, setEditTarget] = useState<ChatMessage | null>(null);
  const [savingEdit, setSavingEdit] = useState(false);
  const [copiedMessageId, setCopiedMessageId] = useState<string | null>(null);
  const [selectedMessageIds, setSelectedMessageIds] = useState<Set<string>>(() => new Set());
  const [selectedConversationIds, setSelectedConversationIds] = useState<Set<string>>(() => new Set());
  const [touchSelectionEnabled, setTouchSelectionEnabled] = useState(false);
  const [deletingMessage, setDeletingMessage] = useState(false);
  const [deletingConversations, setDeletingConversations] = useState(false);
  const [conversationActionError, setConversationActionError] = useState("");
  const chatMessagesRef = useRef<HTMLDivElement>(null);
  const chatPanelRef = useRef<HTMLDivElement>(null);
  const composerInputRef = useRef<HTMLTextAreaElement>(null);
  const documentInputRef = useRef<HTMLInputElement>(null);
  const nearBottomRef = useRef(true);
  const typingTimeoutRef = useRef<number | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const recordingStartingRef = useRef(false);
  const recordingChunksRef = useRef<Blob[]>([]);
  const recordingTimerRef = useRef<number | null>(null);
  const recordingStreamRef = useRef<MediaStream | null>(null);
  const keepRecordingRef = useRef(true);
  const longPressTimerRef = useRef<number | null>(null);
  const conversationLongPressTimerRef = useRef<number | null>(null);
  const longPressTriggeredRef = useRef(false);
  const conversationLongPressTriggeredRef = useRef(false);
  const ignoreMousePressRef = useRef(false);
  const ignoreConversationMousePressRef = useRef(false);
  const swipeGestureRef = useRef<{ id: string; startX: number; startY: number; deltaX: number; active: boolean } | null>(null);
  const [swipeReplyState, setSwipeReplyState] = useState<{ id: string; offset: number } | null>(null);
  const recipientId = params.get("recipient");
  const selectedId = params.get("conversation") || (recipientId ? conversations.find(item => item.participantId === recipientId || (item.buyerId === user?.uid ? item.sellerId : item.buyerId) === recipientId)?._id || "draft:" + recipientId : null);
  const chatFullscreen = Boolean(selectedId);
  useLayoutEffect(() => {
    if (!chatFullscreen && !selectedId) return;
    const viewport = window.visualViewport;
    const updateChatViewport = () => {
      document.documentElement.style.setProperty("--chat-viewport-height", `${viewport?.height ?? window.innerHeight}px`);
      document.documentElement.style.setProperty("--chat-viewport-top", `${viewport?.offsetTop ?? 0}px`);
      window.requestAnimationFrame(() => {
        const messages = chatMessagesRef.current;
        if (messages && nearBottomRef.current) messages.scrollTop = messages.scrollHeight;
      });
    };
    let focusTimerA: number | undefined;
    let focusTimerB: number | undefined;
    const handleFocusIn = () => {
      updateChatViewport();
      focusTimerA = window.setTimeout(updateChatViewport, 120);
      focusTimerB = window.setTimeout(updateChatViewport, 300);
    };
    updateChatViewport();
    viewport?.addEventListener("resize", updateChatViewport);
    viewport?.addEventListener("scroll", updateChatViewport);
    window.addEventListener("resize", updateChatViewport);
    document.addEventListener("focusin", handleFocusIn);
    return () => {
      if (focusTimerA) window.clearTimeout(focusTimerA);
      if (focusTimerB) window.clearTimeout(focusTimerB);
      viewport?.removeEventListener("resize", updateChatViewport);
      viewport?.removeEventListener("scroll", updateChatViewport);
      window.removeEventListener("resize", updateChatViewport);
      document.removeEventListener("focusin", handleFocusIn);
      document.documentElement.style.removeProperty("--chat-viewport-height");
      document.documentElement.style.removeProperty("--chat-viewport-top");
    };
  }, [chatFullscreen, selectedId]);
  const filteredConversations = useMemo(() => {
    const query = conversationSearch.trim().toLowerCase();
    return (Array.isArray(conversations) ? conversations : []).filter((item) => {
      if (inboxFilter === "archived") return item.archived;
      if (item.archived) return false;
      if (inboxFilter === "store" && (item.contextType === "jobs" || item.contextType === "group")) return false;
      if (inboxFilter === "jobs" && item.contextType !== "jobs") return false;
      if (inboxFilter === "unread" && !item.unreadBy?.includes(user?.uid || "")) return false;
      if (inboxFilter === "drafts" && !readChatCache(user?.uid, "draft-text:" + item._id, "").trim()) return false;
      return true;
    }).filter((item) => !query || [
      getConversationName(item, user?.uid),
      getConversationRoleLabel(item, user?.uid),
      item.productTitle,
      item.lastMessage,
      item.buyerName,
      item.sellerName,
    ].join(" ").toLowerCase().includes(query));
  }, [conversationSearch, conversations, draftVersion, inboxFilter, user?.uid]);
  const activeId = selectedId || filteredConversations[0]?._id;
  const messageCache = useRef(new Map<string, ChatMessage[]>());
  if (activeId && !messageCache.current.has(activeId)) {
    const cached = readChatCache<ChatMessage[] | null>(user?.uid, activeId, null);
    if (cached) messageCache.current.set(activeId, cached);
  }
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; }; }, []);
  const messageRequest = useRef(0);
  const historyRetryTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const historyRetryAttempt = useRef(0);
  const historyRefresh = useRef<() => void>(() => undefined);
  const historyRefreshPending = useRef(false);
  const historyFlight = useRef<{ id: string; controller: AbortController; promise: Promise<void> } | null>(null);
  const inboxFlight = useRef<Promise<void> | null>(null);
  const inboxController = useRef<AbortController | null>(null);
  const inboxBootstrapped = useRef(false);
  const warmQueue = useRef<ReturnType<typeof createChatWarmup> | null>(null);
  const visibleChatIds = useRef(new Set<string>());
  const conversationListRef = useRef<HTMLElement>(null);
  const [historyCursor, setHistoryCursor] = useState<string | null>(null);
  const [loadingOlder, setLoadingOlder] = useState(false);
  type Outgoing = { id: string; chatId: string; payload: Partial<ChatMessage>; recipient?: string; paused?: boolean };
  const uploadRequest = useRef<{ id: string; controller: AbortController } | null>(null);
  const [uploadProgress, setUploadProgress] = useState<Record<string, number>>({});
  const outbox = useRef<Outgoing[]>(readChatCache(user?.uid, "outbox", []));
  const flushing = useRef(false);
  const refreshRef = useRef<() => void>(() => undefined);
  const activeIdRef = useRef(activeId);
  activeIdRef.current = activeId;
  const [loadedMessageId, setLoadedMessageId] = useState<string>();
  const visibleMessages = loadedMessageId === activeId ? messages : messageCache.current.get(activeId || "") || EMPTY_CHAT_MESSAGES;
  useEffect(() => {
    if (loadedMessageId) {
      messageCache.current.set(loadedMessageId, messages);
      writeChatCache(user?.uid, loadedMessageId, messages.slice(-100));
    }
  }, [loadedMessageId, messages, user?.uid]);
  const pendingProductId = params.get("product") || undefined;
  const clearProductContext = () => {
    if (pendingProductId) setParams(current => { const next = new URLSearchParams(current); next.delete("product"); return next; }, { replace: true });
  };
  const active = useMemo(() => conversations.find((item) => item._id === activeId) || (selectedId ? readChatCache<RichConversation | null>(user?.uid, "conversation:" + selectedId, null) : null) || (recipientId ? { _id: "draft:" + recipientId, buyerId: user?.uid || "", sellerId: recipientId, participantId: recipientId, participantName: params.get("name") || "SMAJ user", profileImage: params.get("avatar") || "", productId: pendingProductId || "", productTitle: params.get("title") || "", productImage: params.get("image") || "", updatedAt: "" } : undefined), [activeId, conversations, params, pendingProductId, recipientId, selectedId, user?.uid]);
  const [livePresence, setLivePresence] = useState<Record<string, Partial<RichConversation>>>({});
  const [presenceNow, setPresenceNow] = useState(Date.now());
  const presenceOffset = useRef(0);
  const presenceRecipient = active ? (active.buyerId === user?.uid ? active.sellerId : active.buyerId) : recipientId;
  useEffect(() => {
    if (!user?.uid) return;
    let stopped = false, flight = false;
    let request: AbortController | undefined;
    const refresh = async () => {
      if (stopped) return;
      setPresenceNow(Date.now() + presenceOffset.current);
      if (flight || document.hidden || !navigator.onLine) return;
      flight = true;
      request = new AbortController();
      try {
        const { data } = await axiosClient.get<{ serverTime: number; peers: Array<Partial<RichConversation> & { uid: string }> }>("/messages/presence", {
          params: { recipient: presenceRecipient || undefined }, signal: request.signal, timeout: 8000, smajSkipReadRetry: true,
          headers: { "X-SMAJ-Chat-Owner": user.uid, "X-SMAJ-Silent": "true" },
        });
        if (stopped) return;
        presenceOffset.current = data.serverTime - Date.now();
        setPresenceNow(data.serverTime);
        setLivePresence(Object.fromEntries(data.peers.map(peer => [peer.uid, peer])));
      } catch { /* Existing leases still expire locally while reconnecting. */ }
      finally { flight = false; }
    };
    void refresh();
    const poll = window.setInterval(() => void refresh(), 5000);
    const clock = window.setInterval(() => { if (!stopped && !document.hidden) setPresenceNow(Date.now() + presenceOffset.current); }, 1000);
    window.addEventListener("online", refresh);
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      stopped = true; request?.abort(); window.clearInterval(poll); window.clearInterval(clock);
      window.removeEventListener("online", refresh); window.removeEventListener("focus", refresh); document.removeEventListener("visibilitychange", refresh);
    };
  }, [user?.uid, presenceRecipient]);
  const withPresence = (conversation: RichConversation) => {
    const peer = conversation.buyerId === user?.uid ? conversation.sellerId : conversation.buyerId;
    return { ...conversation, ...livePresence[peer] };
  };
  const isConversationOnline = (conversation: RichConversation) => isPresenceOnline(withPresence(conversation), presenceNow);
  const formatLastSeen = (conversation: RichConversation) => formatPresenceLastSeen(withPresence(conversation), presenceNow);
  const inboxIds = conversations.map(item => item._id).join(",");
  useEffect(() => {
    if (!user?.uid) return;
    const queue = createChatWarmup({
      read: id => savedChatHistory(user.uid, id, messageCache.current),
      fetch: async (id, signal) => {
        const { data } = await axiosClient.get<{ messages: ChatMessage[]; nextCursor: string | null }>("/messages/" + id, { params: { preview: "true", light: "1", limit: 12 }, signal, timeout: 10000, smajSkipReadRetry: true, headers: { "X-SMAJ-Silent": "true", "X-SMAJ-Chat-Owner": user.uid } });
        if (!signal.aborted) writeChatCache(user.uid, "page:" + id, { nextCursor: data.nextCursor });
        return data.messages;
      },
      save: (id, history) => {
        messageCache.current.set(id, history);
        writeChatCache(user.uid, id, history.slice(-100));
        if (activeIdRef.current === id) { setMessages(history); setLoadedMessageId(id); }
      },
      current: () => alive.current && navigator.onLine,
    });
    warmQueue.current = queue;
    const reconnect = () => queue.enqueue([...visibleChatIds.current]);
    window.addEventListener("online", reconnect);
    return () => { queue.dispose(); warmQueue.current = null; window.removeEventListener("online", reconnect); };
  }, [user?.uid]);
  useEffect(() => {
    const list = conversationListRef.current;
    if (!list) return;
    const nodes = list.querySelectorAll<HTMLElement>("[data-conversation-id]");
    if (typeof IntersectionObserver === "undefined") { warmQueue.current?.enqueue(inboxIds.split(",").filter(Boolean)); return; }
    const visible = visibleChatIds.current;
    const observer = new IntersectionObserver(entries => {
      for (const entry of entries) {
        const id = (entry.target as HTMLElement).dataset.conversationId!;
        if (entry.isIntersecting) visible.add(id); else visible.delete(id);
      }
      warmQueue.current?.enqueue([...visibleChatIds.current]);
    }, { rootMargin: "300px" });
    nodes.forEach(node => observer.observe(node));
    return () => { observer.disconnect(); visible.clear(); };
  }, [inboxIds, loadingConversations]);

  useLayoutEffect(() => {
    const panel = chatPanelRef.current;
    if (!panel) return;
    const header = panel.querySelector(":scope > header");
    const composer = panel.querySelector(":scope > .chat-composer-dock, :scope > form, :scope > .voice-note-composer");
    const update = () => {
      panel.style.setProperty("--chat-header-height", (header?.getBoundingClientRect().height || 76) + "px");
      panel.style.setProperty("--chat-composer-height", (composer?.getBoundingClientRect().height || 60) + "px");
    };
    update();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(update);
    if (header) observer?.observe(header);
    if (composer) observer?.observe(composer);
    window.addEventListener("resize", update);
    return () => { observer?.disconnect(); window.removeEventListener("resize", update); };
  }, [chatFullscreen, activeId, recording, voicePreview, composerExpanded]);
  const selectedMessages = useMemo(
    () => messages.filter((item) => selectedMessageIds.has(item._id) && !item.deletedForEveryone),
    [messages, selectedMessageIds]
  );
  const canDeleteSelectedForEveryone = selectedMessages.length > 0 && selectedMessages.every(
    (item) => item.senderId === user?.uid && Date.now() - new Date(item.createdAt).getTime() <= 15 * 60 * 1000
  );
  const selectedConversations = useMemo(
    () => conversations.filter((item) => selectedConversationIds.has(item._id)),
    [conversations, selectedConversationIds]
  );

  const archiveConversation = async (conversationId: string, archive: boolean) => {
    setMoreOpen(false);
    if (conversationId.startsWith("draft:")) return;
    try {
      const { data } = await axiosClient.patch<{ conversation?: RichConversation }>(`/messages/${conversationId}/archive`, { archive });
      if (data.conversation) {
        setConversations((current) => current.map((item) => item._id === conversationId ? { ...item, ...data.conversation } : item));
      }
      if (archive) setParams({});
      await loadConversations();
    } catch {
      setVoiceError("Could not update archive. Try again.");
    }
  };

  const submitConversationReport = async () => {
    if (!active) return;
    try {
      await axiosClient.post("/support", { source: "conversation-report", topic: "Safety report", message: `${reportReason}\nConversation: ${active._id}\nProduct: ${active.productTitle || "Not specified"}` });
      setReportOpen(false);
      setVoiceError("Report sent for review.");
    } catch {
      setVoiceError("Could not send the report. Try again.");
    }
  };

  const loadConversations = useCallback(() => {
    if (inboxFlight.current) return inboxFlight.current;
    const controller = new AbortController(); inboxController.current = controller;
    const request = (async () => {
      try {
        const { data } = await axiosClient.get<{ conversations: RichConversation[]; previews?: Record<string, { messages: ChatMessage[]; nextCursor: string | null }> }>("/messages", { params: { context: "all", includePreviews: inboxBootstrapped.current ? "0" : "1" }, signal: controller.signal, smajSkipReadRetry: true, headers: { "X-SMAJ-Chat-Owner": user?.uid || "", "X-SMAJ-Silent": "true" } });
        if (!alive.current) return;
        for (const [id, page] of Object.entries(data.previews || {})) {
          const merged = mergeChatMessages(savedChatHistory(user?.uid, id, messageCache.current) || [], page.messages);
          messageCache.current.set(id, merged);
          writeChatCache(user?.uid, id, merged.slice(-100));
          writeChatCache(user?.uid, "page:" + id, { nextCursor: page.nextCursor });
        }
        inboxBootstrapped.current = true;
        setInboxError(false);
        for (const item of data.conversations || []) writeChatCache(user?.uid, "conversation:" + item._id, item);
        setConversations(data.conversations || []);
        writeChatCache(user?.uid, "inbox", data.conversations || []);
      } catch { if (alive.current && !controller.signal.aborted) setInboxError(true); }
      finally { if (alive.current) setLoadingConversations(false); }
    })().finally(() => { inboxFlight.current = null; });
    inboxFlight.current = request;
    return request;
  }, [user?.uid]);

  const loadMessages = useCallback(async () => {
    if (!selectedId && !chatFullscreen) return;
    if (!activeId) {
      setMessages([]);
      setLoadingMessages(false);
      return;
    }
    if (activeId.startsWith("draft:")) { setMessages(messageCache.current.get(activeId) || []); setLoadedMessageId(activeId); setLoadingMessages(false); setHistoryCursor(null); return; }
    if (historyFlight.current?.id === activeId) { historyRefreshPending.current = true; return historyFlight.current.promise; }
    historyFlight.current?.controller.abort();
    const controller = new AbortController();
    const request = ++messageRequest.current;
    const cached = savedChatHistory(user?.uid, activeId, messageCache.current);
    const run = async () => {
    setHistoryError("");
    setHistoryCursor(readChatCache<{ nextCursor: string | null }>(user?.uid, "page:" + activeId, { nextCursor: null }).nextCursor);
    setLoadingMessages(!cached);
    if (cached) { setMessages(cached); setLoadedMessageId(activeId); }
    try {
      const confirmed = cached?.filter(item => !item.deliveryState) || [];
      const newestKnown = confirmed[confirmed.length - 1]?._id;
      const data = await fetchChatHistory(async before => {
        const response = await axiosClient.get<{ conversation?: RichConversation; messages: ChatMessage[]; nextCursor?: string }>(`/messages/${activeId}`, { params: { before, light: "1" }, signal: controller.signal, timeout: 10000, smajSkipReadRetry: true, headers: { "X-SMAJ-Chat-Owner": user?.uid || "", "X-SMAJ-Silent": "true" } });
        return response.data;
      }, newestKnown, () => alive.current && !controller.signal.aborted && request === messageRequest.current && activeIdRef.current === activeId, latest => {
        const previous = messageCache.current.get(activeId) || [];
        const oldest = latest.messages[0]?._id;
        const retained = previous.filter(item => item.deliveryState || (oldest && item._id < oldest));
        const merged = mergeChatMessages(retained, latest.messages, previous);
        messageCache.current.set(activeId, merged);
        writeChatCache(user?.uid, activeId, merged.slice(-100));
        setMessages(merged); setLoadedMessageId(activeId); setLoadingMessages(false); setConnectionState("live");
        if (latest.conversation) setConversations(current => current.map(item => item._id === latest.conversation!._id ? {...item,...latest.conversation} : item));
      });
      if (!data) return;
      if (!alive.current) return;
      if (historyRetryTimer.current) clearTimeout(historyRetryTimer.current);
      historyRetryAttempt.current = 0;
      setConnectionState("live");
      const history = messageCache.current.get(activeId) || [];
      const oldest = data.messages?.[0]?._id;
      const retained = history.filter(item => item.deliveryState || (oldest && item._id < oldest));
      const merged = mergeChatMessages(retained, data.messages || [], history);
      messageCache.current.set(activeId, merged);
      writeChatCache(user?.uid, activeId, merged.slice(-100));
      if (activeIdRef.current !== activeId) return;
      setHistoryCursor(data.nextCursor || null);
      writeChatCache(user?.uid, "page:" + activeId, { nextCursor: data.nextCursor || null });
      setMessages(merged);
      setLoadedMessageId(activeId);
      if (data.conversation) {
        const conversation = data.conversation;
        writeChatCache(user?.uid, "conversation:" + conversation._id, conversation);
        setConversations(current => current.some(item => item._id === conversation._id)
          ? current.map(item => item._id === conversation._id ? { ...item, ...conversation } : item)
          : [conversation, ...current]);
      }
    } catch (error) {
      if (!alive.current || controller.signal.aborted || request !== messageRequest.current || activeIdRef.current !== activeId) return;
      const status = isAxiosError(error) ? error.response?.status : undefined;
      if (status === 401 || status === 403 || status === 404) {
        setHistoryError(status === 401 ? "Please sign in again to open this chat." : "This conversation is unavailable.");
        if (status !== 401) { messageCache.current.delete(activeId); writeChatCache(user?.uid, activeId, []); setMessages([]); setLoadedMessageId(activeId); }
      }
      else if (!messageCache.current.get(activeId)?.length) setHistoryError(navigator.onLine ? "Messages could not load. Please retry." : "Connect to load this conversation.");
      else {
        setConnectionState(navigator.onLine ? "syncing" : "offline");
        if (historyRetryTimer.current) clearTimeout(historyRetryTimer.current);
        historyRetryTimer.current = setTimeout(() => { if (alive.current && !document.hidden && activeIdRef.current === activeId) historyRefresh.current(); }, Math.min(30000, 1000 * 2 ** historyRetryAttempt.current++));
      }
    } finally {
      if (alive.current && !controller.signal.aborted && request === messageRequest.current && activeIdRef.current === activeId) setLoadingMessages(false);
    }
    };
    const promise = run().finally(() => {
      if (historyFlight.current?.controller !== controller) return;
      historyFlight.current = null;
      if (historyRefreshPending.current && alive.current && !controller.signal.aborted && activeIdRef.current === activeId) {
        historyRefreshPending.current = false;
        historyRefresh.current();
      }
    });
    historyFlight.current = { id: activeId, controller, promise };
    return promise;
  }, [activeId, selectedId, chatFullscreen, user?.uid]);

  historyRefresh.current = () => { void loadMessages(); };
  refreshRef.current = () => { void loadMessages(); void loadConversations(); };
  useEffect(() => {
    if (!recipientId || params.get("conversation")) return;
    const controller = new AbortController();
    axiosClient.get<{ conversation: RichConversation }>("/messages/direct/" + encodeURIComponent(recipientId), { signal: controller.signal }).then(({ data }) => {
      if (!alive.current || controller.signal.aborted) return;
      const conversation = { ...data.conversation, ...(pendingProductId ? { productId: pendingProductId, productTitle: params.get("title") || "", productImage: params.get("image") || "" } : {}) };
      writeChatCache(user?.uid, "conversation:" + conversation._id, conversation);
      setConversations(current => [conversation, ...current.filter(item => item._id !== conversation._id)]);
      if (!conversation._id.startsWith("draft:")) {
        const draftId = "draft:" + recipientId;
        const history = mergeChatMessages(savedChatHistory(user?.uid, conversation._id, messageCache.current) || [], savedChatHistory(user?.uid, draftId, messageCache.current) || []);
        messageCache.current.set(conversation._id, history);
        writeChatCache(user?.uid, conversation._id, history.slice(-100));
        outbox.current.forEach(item => { if (item.chatId === draftId) { item.chatId = conversation._id; delete item.recipient; } });
        writeChatCache(user?.uid, "outbox", outbox.current);
      }
      if (!conversation._id.startsWith("draft:")) setParams(current => { const next = new URLSearchParams(current); next.set("conversation", conversation._id); return next; }, { replace: true });
    }).catch(() => undefined);
    return () => controller.abort();
  }, [recipientId, params, pendingProductId, setParams, user?.uid]);

  useEffect(() => {
    if (!user?.uid) return;
    let stopped = false;
    let cursor = "";
    let historyVersions = new Map(readChatCache<RichConversation[]>(user.uid, "inbox", []).map(item => [item._id, conversationHistoryVersion(item)]));
    let timer: ReturnType<typeof setTimeout>;
    let controller: AbortController;
    let generation = 0;
    const synchronize = async (run = generation) => {
      if (stopped || run !== generation || document.hidden || !navigator.onLine) return;
      controller = new AbortController();
      try {
        const { data } = await axiosClient.get<{ cursor: string; conversations: RichConversation[] }>("/messages/sync", { params: { cursor, context: "all" }, timeout: 30000, signal: controller.signal, smajSkipReadRetry: true, headers: { "X-SMAJ-Silent": "true", "X-SMAJ-Chat-Owner": user?.uid || "" } });
        if (stopped || run !== generation) return;
        setConnectionState("live");
        const changed = cursor !== data.cursor;
        cursor = data.cursor;
        const nextConversations = Array.isArray(data?.conversations) ? data.conversations : null;
        if (nextConversations) {
          setConversations(nextConversations);
          writeChatCache(user.uid, "inbox", nextConversations);
          nextConversations.forEach(item => writeChatCache(user.uid, "conversation:" + item._id, item));
          if (changed) {
            const nextVersions = new Map(nextConversations.map(item => [item._id, conversationHistoryVersion(item)]));
            const currentId = activeIdRef.current;
            if (currentId && nextVersions.has(currentId) && nextVersions.get(currentId) !== historyVersions.get(currentId)) historyRefresh.current();
            historyVersions = nextVersions;
          }
        }
        timer = setTimeout(() => void synchronize(run), 50);
      } catch { if (!stopped && run === generation) { setConnectionState(navigator.onLine ? "syncing" : "offline"); timer = setTimeout(() => void synchronize(run), 3000); } }
    };
    const reconnect = () => { setConnectionState(navigator.onLine ? "syncing" : "offline"); generation++; clearTimeout(timer); controller?.abort(); cursor = ""; void synchronize(); };
    void loadConversations().then(() => { if (!stopped) void synchronize(); });
    window.addEventListener("offline", reconnect);
    window.addEventListener("online", reconnect);
    document.addEventListener("visibilitychange", reconnect);
    return () => { stopped = true; clearTimeout(timer); controller?.abort(); window.removeEventListener("offline", reconnect); window.removeEventListener("online", reconnect); document.removeEventListener("visibilitychange", reconnect); };
  }, [loadConversations, user?.uid]);

  useEffect(() => {
    if (!composeOpen || composeSearch.trim().length < 2) {
      setComposeUsers([]);
      setComposeLoading(false);
      setComposeError("");
      return;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setComposeLoading(true);
      setComposeError("");
      try {
        const { data } = await axiosClient.get<{ users: ComposeUser[] }>("/users/search", {
          params: { q: composeSearch.trim() },
          signal: controller.signal,
          headers: { "X-SMAJ-Silent": "true" },
        });
        if (!controller.signal.aborted) setComposeUsers(data.users.filter(item => item.uid !== user?.uid && item.allowContact !== false));
      } catch {
        if (!controller.signal.aborted) setComposeError("People could not be searched. Try again.");
      } finally {
        if (!controller.signal.aborted) setComposeLoading(false);
      }
    }, 250);
    return () => { window.clearTimeout(timer); controller.abort(); };
  }, [composeOpen, composeSearch, user?.uid]);

  useEffect(() => {
    if (!messagingSheet) return;
    const controller = new AbortController();
    setMessagingPreferencesLoaded(false);
    setLoadingMessagingPreferences(true);
    setMessagingPreferencesError("");
    setMessagingPreferencesNotice("");
    axiosClient.get<{ settings: MessagingPreferences }>("/messages/preferences", {
      signal: controller.signal,
      headers: { "X-SMAJ-Chat-Owner": user?.uid || "", "X-SMAJ-Silent": "true" },
    }).then(({ data }) => {
      if (!controller.signal.aborted) setMessagingPreferences({
        ...DEFAULT_MESSAGING_PREFERENCES,
        ...data.settings,
        awayMessage: { ...DEFAULT_MESSAGING_PREFERENCES.awayMessage, ...data.settings.awayMessage },
      });
      setMessagingPreferencesLoaded(true);
    }).catch(() => {
      if (!controller.signal.aborted) setMessagingPreferencesError("Messaging settings could not be loaded.");
    }).finally(() => {
      if (!controller.signal.aborted) setLoadingMessagingPreferences(false);
    });
    return () => controller.abort();
  }, [messagingSheet, user?.uid]);

  useEffect(() => {
    const update = () => setDraftVersion(version => version + 1);
    window.addEventListener("smaj-chat-draft-change", update);
    return () => window.removeEventListener("smaj-chat-draft-change", update);
  }, []);

  const flushOutbox = useCallback(async () => {
    if (flushing.current || !navigator.onLine || !user?.uid) return;
    flushing.current = true;
    try {
      while (outbox.current.some(item => !item.paused)) {
        const entry = outbox.current.find(item => !item.paused)!;
        if (!alive.current) break;
        const controller = new AbortController();
        uploadRequest.current = { id: entry.id, controller };
        setUploadProgress(current => { const next = { ...current }; delete next[entry.id]; return next; });
        const pending = (messageCache.current.get(entry.chatId) || []).map(item => item.clientMessageId === entry.id ? { ...item, deliveryState: "pending" as const } : item);
        messageCache.current.set(entry.chatId, pending);
        if (activeIdRef.current === entry.chatId) setMessages(pending);
        try {
          const endpoint = entry.recipient ? "/messages/direct/" + encodeURIComponent(entry.recipient) : "/messages/" + entry.chatId;
          if (entry.payload.messageType === "image" && entry.payload.attachmentDataUrl && !entry.payload.attachmentUrl) {
            const uploaded = await axiosClient.post<{url: string}>("/uploads/image", {image: entry.payload.attachmentDataUrl, purpose: "message-photos"}, {
              signal: controller.signal, timeout: 60000,
              headers: { "X-SMAJ-Silent": "true", "X-SMAJ-Chat-Owner": user.uid },
              onUploadProgress: event => { if (alive.current && event.total) setUploadProgress(current => ({...current, [entry.id]: Math.min(100, Math.floor(event.loaded / event.total! * 100))})); },
            });
            if (!alive.current || controller.signal.aborted) break;
            entry.payload = {...entry.payload, attachmentUrl: uploaded.data.url};
            delete entry.payload.attachmentDataUrl;
            writeChatCache(user.uid, "outbox", outbox.current);
          }
          if (entry.payload.messageType === "document" && entry.payload.attachmentMimeType?.startsWith("video/") && entry.payload.attachmentDataUrl && !entry.payload.attachmentUrl) {
            const uploaded = await axiosClient.post<{url: string}>("/uploads/video", {video: entry.payload.attachmentDataUrl, name: entry.payload.attachmentName || "chat-video", purpose: "message-videos"}, {
              signal: controller.signal, timeout: 300_000,
              headers: { "X-SMAJ-Silent": "true", "X-SMAJ-Chat-Owner": user.uid },
              onUploadProgress: event => { if (alive.current && event.total) setUploadProgress(current => ({...current, [entry.id]: Math.min(100, Math.floor(event.loaded / event.total! * 100))})); },
            });
            if (!alive.current || controller.signal.aborted) break;
            entry.payload = {...entry.payload, attachmentUrl: uploaded.data.url};
            delete entry.payload.attachmentDataUrl;
            writeChatCache(user.uid, "outbox", outbox.current);
          }
          const { data } = await axiosClient.post<{ message: ChatMessage; conversation: RichConversation }>(endpoint, { ...entry.payload, clientMessageId: entry.id }, { signal: controller.signal, timeout: 60000, onUploadProgress: event => {
            if (alive.current && event.total) setUploadProgress(current => ({ ...current, [entry.id]: Math.min(100, Math.floor(event.loaded / event.total! * 100)) }));
          }, headers: { "X-SMAJ-Silent": "true", "X-SMAJ-Chat-Owner": user.uid } });
          if (!alive.current) break;
          const id = data.message.conversationId;
          const history = mergeChatMessages(mergeChatMessages(messageCache.current.get(id) || [], messageCache.current.get(entry.chatId) || []), [data.message]);
          messageCache.current.set(entry.chatId, history);
          messageCache.current.set(id, history);
          writeChatCache(user.uid, id, history.slice(-100));
          writeChatCache(user.uid, "conversation:" + id, data.conversation);
          outbox.current = outbox.current.filter(item => item.id !== entry.id);
          outbox.current.forEach(item => { if (item.chatId === entry.chatId) { item.chatId = id; delete item.recipient; } });
          writeChatCache(user.uid, "outbox", outbox.current);
          if (activeIdRef.current === entry.chatId || activeIdRef.current === id) {
            setMessages(history); setLoadedMessageId(id);
            if (entry.recipient) setParams(current => { const next = new URLSearchParams(current); next.set("conversation", id); next.delete("product"); return next; }, { replace: true });
          }
          setConversations(current => [data.conversation, ...current.filter(item => item._id !== id && item._id !== entry.chatId)]);
          refreshRef.current();
        } catch (error) {
          if (!alive.current) break;
          entry.paused = true;
          writeChatCache(user.uid, "outbox", outbox.current);
          const failed = (messageCache.current.get(entry.chatId) || []).map(item => item.clientMessageId === entry.id ? { ...item, deliveryState: "failed" as const } : item);
          messageCache.current.set(entry.chatId, failed);
          writeChatCache(user.uid, entry.chatId, failed.slice(-100));
          if (activeIdRef.current === entry.chatId) setMessages(failed);
          if (isAxiosError(error) && error.response && error.response.status >= 400 && error.response.status < 500 && ![401, 408, 409, 429].includes(error.response.status)) {
            outbox.current = outbox.current.filter(item => item.id !== entry.id);
            writeChatCache(user.uid, "outbox", outbox.current);
            setVoiceError(error.response.data?.message || "Message was rejected. Please try again.");
          }
          break;
        }
      }
    } finally { uploadRequest.current = null; flushing.current = false; }
  }, [setParams, user?.uid]);
  useEffect(() => {
    const retry = () => { void flushOutbox(); };
    retry();
    const timer = window.setInterval(retry, 5000);
    window.addEventListener("online", retry);
    return () => { window.clearInterval(timer); window.removeEventListener("online", retry); };
  }, [flushOutbox]);

  const retryMessage = (message: ChatMessage) => {
    const entry = outbox.current.find(item => item.id === message.clientMessageId);
    if (!entry) { setVoiceError("This message cannot be retried. Please send it again."); return; }
    entry.paused = false;
    const pending = (messageCache.current.get(entry.chatId) || []).map(item => item.clientMessageId === entry.id ? { ...item, deliveryState: "pending" as const } : item);
    messageCache.current.set(entry.chatId, pending);
    writeChatCache(user?.uid, entry.chatId, pending.slice(-100));
    if (activeIdRef.current === entry.chatId) setMessages(pending);
    writeChatCache(user?.uid, "outbox", outbox.current);
    void flushOutbox();
  };
  const cancelMessage = (message: ChatMessage) => {
    const entry = outbox.current.find(item => item.id === message.clientMessageId);
    if (!entry) return;
    entry.paused = true;
    writeChatCache(user?.uid, "outbox", outbox.current);
    const failed = (messageCache.current.get(entry.chatId) || []).map(item => item.clientMessageId === entry.id ? { ...item, deliveryState: "failed" as const } : item);
    messageCache.current.set(entry.chatId, failed);
    writeChatCache(user?.uid, entry.chatId, failed.slice(-100));
    if (activeIdRef.current === entry.chatId) setMessages(failed);
    if (uploadRequest.current?.id === entry.id) uploadRequest.current.controller.abort();
  };
  useEffect(() => () => { uploadRequest.current?.controller.abort(); }, []);

  const sendMessage = async (payload: Partial<ChatMessage>) => {
    if (!activeId || !user?.uid) return;
    const id = globalThis.crypto?.randomUUID?.() || "msg_" + Date.now() + "_" + Math.random().toString(36).slice(2);
    const entry: Outgoing = { id, chatId: activeId, payload, ...(activeId.startsWith("draft:") ? { recipient: activeId.slice(6) } : {}) };
    const optimistic: ChatMessage = { ...payload, _id: id, clientMessageId: id, conversationId: activeId, senderId: user.uid, senderName: user.displayName || user.username || "You", message: payload.message || (payload.messageType === "voice" ? "Voice message" : "Attachment"), createdAt: new Date().toISOString(), deliveryState: "pending" };
    const next = mergeChatMessages(messageCache.current.get(activeId) || [], [optimistic]);
    messageCache.current.set(activeId, next);
    setMessages(next); setLoadedMessageId(activeId);
    writeChatCache(user.uid, activeId, next.slice(-100));
    outbox.current.push(entry);
    if (!writeChatCache(user.uid, "outbox", outbox.current)) setVoiceError("Device storage is unavailable. Keep this chat open until your message is sent.");
    void flushOutbox();
  };

  useEffect(() => {
    historyFlight.current?.controller.abort();
    historyFlight.current = null;
    if (historyRetryTimer.current) clearTimeout(historyRetryTimer.current);
    historyRetryAttempt.current = 0;
    setHistoryError("");
    historyRefreshPending.current = false;
    const initial = window.setTimeout(() => void loadMessages(), 0);
    const refresh = () => { if (!document.hidden) void loadMessages(); };
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.clearTimeout(initial);
      document.removeEventListener("visibilitychange", refresh);
      if (historyRetryTimer.current) clearTimeout(historyRetryTimer.current);
      historyFlight.current?.controller.abort();
      historyFlight.current = null;
    };
  }, [loadMessages]);

  useEffect(() => () => {
    keepRecordingRef.current = false;
    inboxController.current?.abort();
    sendAfterStopRef.current = false;
    if (recorderRef.current && recorderRef.current.state !== "inactive") recorderRef.current.stop();
    if (typingTimeoutRef.current) window.clearTimeout(typingTimeoutRef.current);
    if (recordingTimerRef.current) window.clearInterval(recordingTimerRef.current);
    if (longPressTimerRef.current) window.clearTimeout(longPressTimerRef.current);
    if (conversationLongPressTimerRef.current) window.clearTimeout(conversationLongPressTimerRef.current);
    recordingStreamRef.current?.getTracks().forEach((track) => track.stop());
  }, []);

  useEffect(() => {
    const query = window.matchMedia("(max-width: 1023px)");
    const update = () => setTouchSelectionEnabled(query.matches);
    update();
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);

  useLayoutEffect(() => {
    setText(readChatCache(user?.uid, "draft-text:" + activeId, ""));
    setSelectedMessageIds(new Set());
    setSelectedConversationIds(new Set());
    setMenuMessageId(null);
    setReactionPickerMessageId(null);
    setReplyTarget(null);
    setEditTarget(null);
  }, [activeId, user?.uid]);

  useEffect(() => {
    if (!menuMessageId) return;
    const closeMenu = () => setMenuMessageId(null);
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMenuMessageId(null);
    };
    window.addEventListener("click", closeMenu);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      window.removeEventListener("click", closeMenu);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [menuMessageId]);

  useEffect(() => {
    setSelectedMessageIds((current) => {
      const availableIds = new Set(messages.filter((item) => !item.deletedForEveryone).map((item) => item._id));
      const next = new Set([...current].filter((id) => availableIds.has(id)));
      return next.size === current.size ? current : next;
    });
  }, [messages]);

  useEffect(() => {
    setSelectedConversationIds((current) => {
      const availableIds = new Set(filteredConversations.map((item) => item._id));
      const next = new Set([...current].filter((id) => availableIds.has(id)));
      return next.size === current.size ? current : next;
    });
  }, [filteredConversations]);

  const setTyping = useCallback((typing: boolean) => {
    if (!activeId || activeId.startsWith("draft:")) return;
    axiosClient.post(`/messages/${activeId}/typing`, { typing }).catch(() => undefined);
  }, [activeId]);

  const toggleComposer = (expanded: boolean) => {
    const input = composerInputRef.current;
    const start = input?.selectionStart ?? 0;
    const end = input?.selectionEnd ?? start;
    flushSync(() => setComposerExpanded(expanded));
    input?.focus({ preventScroll: true });
    input?.setSelectionRange(start, end);
  };

  useEffect(() => {
    if (!composerExpanded) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        toggleComposer(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [composerExpanded]);

  useLayoutEffect(() => {
    const input = composerInputRef.current;
    if (!input) return;
    const resize = () => {
      if (composerExpanded) {
        input.style.removeProperty("height");
        input.style.removeProperty("overflow-y");
        return;
      }
      input.style.setProperty("height", "0px", "important");
      const height = input.scrollHeight;
      const limit = Math.max(40, Math.min(180, (window.visualViewport?.height ?? window.innerHeight) * 0.35));
      input.style.setProperty("height", Math.min(Math.max(height, 40), limit) + "px", "important");
      input.style.setProperty("overflow-y", height > limit ? "auto" : "hidden", "important");
    };
    resize();
    window.addEventListener("resize", resize);
    window.visualViewport?.addEventListener("resize", resize);
    return () => { window.removeEventListener("resize", resize); window.visualViewport?.removeEventListener("resize", resize); };
  }, [text, composerExpanded, activeId]);

  const handleTextChange = (value: string) => {
    setText(value);
    if (activeId) writeChatCache(user?.uid, "draft-text:" + activeId, value);
    window.dispatchEvent(new Event("smaj-chat-draft-change"));
    if (!value.trim()) {
      if (typingTimeoutRef.current) window.clearTimeout(typingTimeoutRef.current);
      setTyping(false);
      return;
    }
    setTyping(true);
    if (typingTimeoutRef.current) window.clearTimeout(typingTimeoutRef.current);
    typingTimeoutRef.current = window.setTimeout(() => setTyping(false), 1800);
  };

  const { onScroll: handleChatScroll, restore: restoreChatViewport, save: saveChatViewport, jump: scrollToBottom } = useChatViewport(user?.uid, activeId, chatFullscreen, visibleMessages, chatMessagesRef, nearBottomRef, setShowScrollBottom);

  const loadOlder = async () => {
    if (!activeId || !historyCursor || loadingOlder) return;
    const id = activeId;
    setLoadingOlder(true);
    try {
      const { data } = await axiosClient.get<{ messages: ChatMessage[]; nextCursor: string | null }>("/messages/" + id, { params: { before: historyCursor, light: "1" }, smajSkipReadRetry: true, headers: { "X-SMAJ-Chat-Owner": user?.uid || "", "X-SMAJ-Silent": "true" } });
      if (!alive.current || activeIdRef.current !== id) return;
      setMessages(mergeChatMessages(data.messages, messageCache.current.get(id) || []));
      setHistoryCursor(data.nextCursor);
    } catch { setHistoryError("Earlier messages could not load. Please retry."); }
    finally { if (alive.current) setLoadingOlder(false); }
  };
  const copyMessageText = async (item: ChatMessage) => {
    const content = item.message || "";
    if (!content) return;
    try {
      if (navigator.clipboard?.writeText) await navigator.clipboard.writeText(content);
      else {
        const helper = document.createElement("textarea");
        helper.value = content;
        helper.setAttribute("readonly", "");
        helper.style.position = "fixed";
        helper.style.opacity = "0";
        document.body.appendChild(helper);
        helper.select();
        document.execCommand("copy");
        helper.remove();
      }
      setCopiedMessageId(item._id);
      window.setTimeout(() => setCopiedMessageId((current) => (current === item._id ? null : current)), 1800);
    } catch {
      setVoiceError("Could not copy message text.");
    } finally {
      setMenuMessageId(null);
    }
  };

  const formatReplyPreview = (item: ChatMessage) => {
    if (item.deletedForEveryone) return "This message was deleted.";
    if (item.message?.trim()) return item.message.trim();
    if (item.messageType === "voice") return "Voice message";
    if (item.messageType === "image") return "Photo";
    if (item.messageType === "document") return item.attachmentName || "Document";
    return "Message";
  };

  const getMessageSenderName = (item: Pick<ChatMessage, "senderId" | "senderName">) => {
    if (item.senderId === user?.uid) return user?.displayName || "You";
    if (active?.contextType === "group") return item.senderName || "Member";
    return active ? getConversationName(active, user?.uid) : "User";
  };

  const buildReplyPayload = (activeReply: ChatMessage | null) => {
    if (!activeReply || activeReply.deliveryState || activeReply.messageType === "system") return {};
    return {
      replyToMessageId: activeReply._id,
      replyTo: {
        messageId: activeReply._id,
        senderId: activeReply.senderId,
        senderName: getMessageSenderName(activeReply),
        message: formatReplyPreview(activeReply),
        messageType: activeReply.messageType || "text",
      },
    };
  };

  const shareMessageItem = async (item: ChatMessage) => {
    if (item.deletedForEveryone) return;
    setMenuMessageId(null);
    const shareText = item.message?.trim() || formatReplyPreview(item);
    const shareUrl = item.attachmentUrl || undefined;
    if (typeof navigator !== "undefined" && typeof navigator.share === "function") {
      try {
        await navigator.share({
          title: "SMAJ Pi Hub",
          text: shareText,
          ...(shareUrl ? { url: shareUrl } : {}),
        });
        return;
      } catch (err) {
        if (err instanceof DOMException && err.name === "AbortError") return;
      }
    }
    await copyMessageText({ ...item, message: shareUrl ? `${shareText}\n${shareUrl}` : shareText });
  };

  const toggleMessageReaction = async (item: ChatMessage, emoji: string) => {
    if (!activeId || activeId.startsWith("draft:") || !user?.uid || item.deletedForEveryone || item.deliveryState) return;
    const currentReactions = item.reactions || [];
    const hadSame = currentReactions.some((entry) => entry.userId === user.uid && entry.emoji === emoji);
    const nextReactions = currentReactions.filter((entry) => entry.userId !== user.uid);
    if (!hadSame) nextReactions.push({ emoji, userId: user.uid });
    const applyUpdate = (list: ChatMessage[]) => list.map((entry) => (entry._id === item._id ? { ...entry, reactions: nextReactions } : entry));
    const baseList = messageCache.current.get(activeId) || messages;
    const updatedCache = applyUpdate(baseList);
    messageCache.current.set(activeId, updatedCache);
    setMessages(applyUpdate);
    writeChatCache(user.uid, activeId, updatedCache.slice(-100));
    setSelectedMessageIds(new Set());
    setMenuMessageId(null);
    setReactionPickerMessageId(null);
    setMoreOpen(false);
    try {
      const { data } = await axiosClient.post<{ message: ChatMessage }>(`/messages/${activeId}/messages/${item._id}/reactions`, { emoji });
      if (Array.isArray(data?.message?.reactions)) {
        const synced = (list: ChatMessage[]) => list.map((entry) => (entry._id === data.message._id ? { ...entry, reactions: data.message.reactions } : entry));
        const syncedCache = synced(messageCache.current.get(activeId) || updatedCache);
        messageCache.current.set(activeId, syncedCache);
        setMessages(synced);
        writeChatCache(user.uid, activeId, syncedCache.slice(-100));
      }
    } catch {
      /* Keep optimistic reaction locally if backend persistence fails or is offline */
    }
  };

  const startReplyToMessage = (item: ChatMessage) => {
    if (item.deletedForEveryone) return;
    setEditTarget(null);
    setReplyTarget(item);
    setMenuMessageId(null);
    window.setTimeout(() => composerInputRef.current?.focus(), 0);
  };

  const startEditMessage = (item: ChatMessage) => {
    if (item.deletedForEveryone || item.senderId !== user?.uid || item.deliveryState || item.messageType === "voice") return;
    setReplyTarget(null);
    setEditTarget(item);
    setText(item.message || "");
    setMenuMessageId(null);
    window.setTimeout(() => composerInputRef.current?.focus(), 0);
  };

  const scrollToQuotedMessage = (messageId: string) => {
    const container = chatMessagesRef.current;
    if (!container) return;
    const escapedId = typeof CSS !== "undefined" && typeof CSS.escape === "function" ? CSS.escape(messageId) : messageId.replace(/"/g, '\\"');
    const target = container.querySelector(`[data-message-id="${escapedId}"]`) as HTMLElement | null;
    if (!target) return;
    target.scrollIntoView({ behavior: "smooth", block: "center" });
    target.classList.add("reply-highlight");
    window.setTimeout(() => target.classList.remove("reply-highlight"), 1400);
  };

  const send = async (event: FormEvent) => {
    event.preventDefault();
    if (!activeId || !text.trim() || savingEdit) return;
    const message = text.trim();
    setComposerExpanded(false);
    if (editTarget) {
      if (activeId.startsWith("draft:") || editTarget.deliveryState) return;
      setSavingEdit(true);
      setVoiceError("");
      try {
        const { data } = await axiosClient.patch<{ message: ChatMessage }>(`/messages/${activeId}/messages/${editTarget._id}`, { message });
        const updated = data.message;
        const nextHistory = (messageCache.current.get(activeId) || []).map((item) => (item._id === updated._id ? { ...item, ...updated } : item));
        messageCache.current.set(activeId, nextHistory);
        setMessages((current) => current.map((item) => (item._id === updated._id ? { ...item, ...updated } : item)));
        writeChatCache(user?.uid, activeId, nextHistory.slice(-100));
        setConversations((current) => current.map((conv) => (conv._id === activeId && (conv.lastMessage === editTarget.message || conv.lastMessageId === editTarget._id) ? { ...conv, lastMessage: updated.message } : conv)));
        setEditTarget(null);
        setText("");
        writeChatCache(user?.uid, "draft-text:" + activeId, "");
      } catch (err) {
        setVoiceError(isAxiosError<{ message?: string }>(err) ? err.response?.data?.message || "Message could not be edited." : "Message could not be edited.");
      } finally {
        setSavingEdit(false);
      }
      return;
    }
    const activeReply = replyTarget;
    setReplyTarget(null);
    setText("");
    writeChatCache(user?.uid, "draft-text:" + activeId, "");
    if (typingTimeoutRef.current) window.clearTimeout(typingTimeoutRef.current);
    setTyping(false);
    nearBottomRef.current = true;
    await sendMessage({
      message,
      productId: pendingProductId,
      ...buildReplyPayload(activeReply),
    });
    clearProductContext();
  };

  const deleteMessage = async (scope: "me" | "everyone") => {
    if (!activeId || activeId.startsWith("draft:") || !deleteTarget || deleteTarget.deliveryState) return;
    setDeletingMessage(true);
    setVoiceError("");
    try {
      const { data } = await axiosClient.delete<{ hidden?: boolean; message?: ChatMessage }>(`/messages/${activeId}/messages/${deleteTarget._id}`, { data: { scope } });
      if (scope === "me" || data.hidden) setMessages((current) => current.filter((item) => item._id !== deleteTarget._id));
      else if (data.message) setMessages((current) => current.map((item) => item._id === data.message?._id ? data.message : item));
      setDeleteTarget(null);
      await loadConversations();
    } catch (err: unknown) {
      setVoiceError(isAxiosError<{ message?: string }>(err) ? err.response?.data?.message || "Message could not be deleted." : "Message could not be deleted.");
    } finally {
      setDeletingMessage(false);
    }
  };

  const archiveSelectedConversations = async (archive: boolean) => {
    if (!selectedConversations.length) return;
    setVoiceError("");
    try {
      await Promise.all(selectedConversations.map((conversation) => axiosClient.patch(`/messages/${conversation._id}/archive`, { archive })));
      setSelectedConversationIds(new Set());
      setManageConversations(false);
      setParams({});
      setConversationActionError("");
      await loadConversations();
    } catch {
      setConversationActionError("Could not update selected chats. Try again.");
    }
  };

  const markSelectedConversationsUnread = async () => {
    if (!selectedConversations.length || !user?.uid) return;
    const currentUserId = user.uid;
    setConversationActionError("");
    try {
      await Promise.all(selectedConversations.map(conversation => axiosClient.patch(`/messages/${conversation._id}/unread`)));
      const selectedIds = new Set(selectedConversations.map(item => item._id));
      setConversations(current => current.map(item => selectedIds.has(item._id)
        ? { ...item, unreadBy: [...new Set([...(item.unreadBy || []), currentUserId])], unreadCount: Math.max(1, item.unreadCount || 0) }
        : item));
      setSelectedConversationIds(new Set());
      setManageConversations(false);
      setConversationActionError("");
    } catch {
      setConversationActionError("Could not mark the selected conversations unread.");
    }
  };

  const startConversationWith = (recipient: ComposeUser) => {
    setComposeOpen(false);
    setComposeSearch("");
    setComposeUsers([]);
    setParams({
      recipient: recipient.uid,
      name: recipient.displayName,
      ...(recipient.avatar ? { avatar: recipient.avatar } : {}),
    });
  };

  const saveMessagingPreferences = async () => {
    setSavingMessagingPreferences(true);
    setMessagingPreferencesError("");
    setMessagingPreferencesNotice("");
    try {
      const { data } = await axiosClient.put<{ settings: MessagingPreferences }>("/messages/preferences", messagingPreferences);
      setMessagingPreferences({
        ...DEFAULT_MESSAGING_PREFERENCES,
        ...data.settings,
        awayMessage: { ...DEFAULT_MESSAGING_PREFERENCES.awayMessage, ...data.settings.awayMessage },
      });
      setMessagingPreferencesNotice("Messaging settings saved.");
    } catch (reason) {
      setMessagingPreferencesError(isAxiosError<{ message?: string }>(reason)
        ? reason.response?.data?.message || "Messaging settings could not be saved."
        : "Messaging settings could not be saved.");
    } finally {
      setSavingMessagingPreferences(false);
    }
  };

  const deleteSelectedConversations = async () => {
    if (!selectedConversations.length) return;
    const count = selectedConversations.length;
    if (!window.confirm(`Delete ${count === 1 ? "this conversation" : `these ${count} conversations`}? It will be removed from your inbox.`)) return;
    setVoiceError("");
    setConversationActionError("");
    setDeletingConversations(true);
    try {
      await Promise.all(selectedConversations.map((conversation) => axiosClient.delete(`/messages/${conversation._id}`)));
      const selectedIds = new Set(selectedConversations.map((conversation) => conversation._id));
      setConversations((current) => current.filter((conversation) => !selectedIds.has(conversation._id)));
      setSelectedConversationIds(new Set());
      setManageConversations(false);
      setParams({});
      setMessages([]);
    } catch {
      setConversationActionError("Could not delete. Please try again.");
    } finally {
      setDeletingConversations(false);
    }
  };

  const deleteSelectedMessages = async (scope: "me" | "everyone") => {
    if (!activeId || selectedMessages.length === 0) return;
    setDeletingMessage(true);
    setVoiceError("");
    try {
      const results = await Promise.all(selectedMessages.map((message) =>
        axiosClient.delete<{ hidden?: boolean; message?: ChatMessage }>(`/messages/${activeId}/messages/${message._id}`, { data: { scope } })
      ));
      const selectedIds = new Set(selectedMessages.map((message) => message._id));
      setMessages((current) => {
        let next = scope === "me"
          ? current.filter((item) => !selectedIds.has(item._id))
          : current;
        results.forEach(({ data }) => {
          if (data.hidden) next = next.filter((item) => !selectedIds.has(item._id));
          else if (data.message) next = next.map((item) => item._id === data.message?._id ? data.message : item);
        });
        return next;
      });
      setSelectedMessageIds(new Set());
      await loadConversations();
    } catch (err: unknown) {
      setVoiceError(isAxiosError<{ message?: string }>(err) ? err.response?.data?.message || "Messages could not be deleted." : "Messages could not be deleted.");
    } finally {
      setDeletingMessage(false);
    }
  };

  const toggleSelectedMessage = (message: ChatMessage) => {
    if (message.deletedForEveryone) return;
    setSelectedMessageIds((current) => {
      const next = new Set(current);
      if (next.has(message._id)) next.delete(message._id);
      else next.add(message._id);
      return next;
    });
  };

  const clearLongPressTimer = () => {
    if (longPressTimerRef.current) window.clearTimeout(longPressTimerRef.current);
    longPressTimerRef.current = null;
  };

  const startMessageLongPress = (message: ChatMessage) => {
    if (message.deletedForEveryone) return;
    longPressTriggeredRef.current = false;
    clearLongPressTimer();
    longPressTimerRef.current = window.setTimeout(() => {
      longPressTriggeredRef.current = true;
      setAttachOpen(false);
      setEmojiOpen(false);
      setReportOpen(false);
      setDeleteTarget(null);
      setMenuMessageId(null);
      setMoreOpen(false);
      setSelectedMessageIds((current) => {
        if (current.has(message._id)) return current;
        return new Set([...current, message._id]);
      });
    }, 550);
  };

  const finishMessagePress = (message: ChatMessage, event: MouseEvent<HTMLElement> | TouchEvent<HTMLElement>) => {
    clearLongPressTimer();
    if (longPressTriggeredRef.current) {
      event.preventDefault();
      window.setTimeout(() => {
        longPressTriggeredRef.current = false;
      }, 300);
      return;
    }
    if (selectedMessageIds.size > 0 && !message.deletedForEveryone) {
      event.preventDefault();
      toggleSelectedMessage(message);
    }
  };

  const handleChatMessagesClick = (event: MouseEvent<HTMLDivElement>) => {
    if (longPressTriggeredRef.current) return;
    const target = event.target as HTMLElement | null;
    if (!target) return;
    if (target.closest("article[data-message-id]") || target.closest(".chat-action-sheet")) return;
    if (selectedMessageIds.size > 0) setSelectedMessageIds(new Set());
    if (deleteTarget) setDeleteTarget(null);
  };

  const handleMessageMouseDown = (message: ChatMessage) => {
    if (ignoreMousePressRef.current) return;
    startMessageLongPress(message);
  };

  const handleMessageMouseUp = (message: ChatMessage, event: MouseEvent<HTMLElement>) => {
    if (ignoreMousePressRef.current) return;
    finishMessagePress(message, event);
  };

  const handleMessageTouchStart = (message: ChatMessage, event: TouchEvent<HTMLElement>) => {
    ignoreMousePressRef.current = true;
    const touch = event.touches[0];
    if (touch && !message.deletedForEveryone && !message.deliveryState && selectedMessageIds.size === 0) {
      swipeGestureRef.current = {
        id: message._id,
        startX: touch.clientX,
        startY: touch.clientY,
        deltaX: 0,
        active: false,
      };
    } else {
      swipeGestureRef.current = null;
    }
    startMessageLongPress(message);
  };

  const handleMessageTouchMove = (message: ChatMessage, event: TouchEvent<HTMLElement>) => {
    const gesture = swipeGestureRef.current;
    const touch = event.touches[0];
    if (!gesture || gesture.id !== message._id || !touch) {
      clearLongPressTimer();
      return;
    }
    const dx = touch.clientX - gesture.startX;
    const dy = touch.clientY - gesture.startY;
    if (Math.abs(dx) > 8 || Math.abs(dy) > 8) {
      clearLongPressTimer();
    }
    if (!gesture.active) {
      if (Math.abs(dy) > 14 && Math.abs(dy) > Math.abs(dx)) {
        swipeGestureRef.current = null;
        setSwipeReplyState(null);
        return;
      }
      if (Math.abs(dx) > 12 && Math.abs(dx) > Math.abs(dy)) {
        gesture.active = true;
      }
    }
    if (gesture.active) {
      const clamped = Math.max(-72, Math.min(72, dx));
      gesture.deltaX = clamped;
      setSwipeReplyState({ id: message._id, offset: clamped });
    }
  };

  const cancelMessageSwipe = () => {
    clearLongPressTimer();
    swipeGestureRef.current = null;
    setSwipeReplyState(null);
  };

  const handleMessageTouchEnd = (message: ChatMessage, event: TouchEvent<HTMLElement>) => {
    const gesture = swipeGestureRef.current;
    swipeGestureRef.current = null;
    setSwipeReplyState(null);
    if (gesture && gesture.id === message._id && gesture.active && Math.abs(gesture.deltaX) >= 48) {
      clearLongPressTimer();
      event.preventDefault();
      startReplyToMessage(message);
      window.setTimeout(() => {
        ignoreMousePressRef.current = false;
      }, 700);
      return;
    }
    finishMessagePress(message, event);
    window.setTimeout(() => {
      ignoreMousePressRef.current = false;
    }, 700);
  };

  const toggleSelectedConversation = (conversation: RichConversation) => {
    setSelectedConversationIds((current) => {
      const next = new Set(current);
      if (next.has(conversation._id)) next.delete(conversation._id);
      else next.add(conversation._id);
      return next;
    });
  };

  const clearConversationLongPressTimer = () => {
    if (conversationLongPressTimerRef.current) window.clearTimeout(conversationLongPressTimerRef.current);
    conversationLongPressTimerRef.current = null;
  };

  const startConversationLongPress = (conversation: RichConversation) => {
    if (!touchSelectionEnabled) return;
    conversationLongPressTriggeredRef.current = false;
    clearConversationLongPressTimer();
    conversationLongPressTimerRef.current = window.setTimeout(() => {
      conversationLongPressTriggeredRef.current = true;
      setSelectedMessageIds(new Set());
      setSelectedConversationIds((current) => current.has(conversation._id) ? current : new Set([...current, conversation._id]));
    }, 550);
  };

  const finishConversationPress = (conversation: RichConversation, event: MouseEvent<HTMLElement> | TouchEvent<HTMLElement>) => {
    if (!touchSelectionEnabled) return;
    clearConversationLongPressTimer();
    if (conversationLongPressTriggeredRef.current) {
      event.preventDefault();
      return;
    }
    if (selectedConversationIds.size > 0) {
      event.preventDefault();
      toggleSelectedConversation(conversation);
      return;
    }
  };

  const handleConversationMouseDown = (conversation: RichConversation) => {
    if (ignoreConversationMousePressRef.current) return;
    startConversationLongPress(conversation);
  };

  const handleConversationMouseUp = (conversation: RichConversation, event: MouseEvent<HTMLElement>) => {
    if (ignoreConversationMousePressRef.current) return;
    finishConversationPress(conversation, event);
    window.setTimeout(() => {
      conversationLongPressTriggeredRef.current = false;
    }, 700);
  };

  const handleConversationTouchStart = (conversation: RichConversation) => {
    ignoreConversationMousePressRef.current = true;
    startConversationLongPress(conversation);
  };

  const handleConversationTouchEnd = (conversation: RichConversation, event: TouchEvent<HTMLElement>) => {
    finishConversationPress(conversation, event);
    window.setTimeout(() => {
      conversationLongPressTriggeredRef.current = false;
      ignoreConversationMousePressRef.current = false;
    }, 700);
  };

  const clearVoicePreview = useCallback(() => {
    setVoicePreview((current) => {
      if (current) URL.revokeObjectURL(current.url);
      return null;
    });
  }, []);

  const clearPendingPhoto = useCallback(() => {
    setPendingPhoto((current) => {
      if (current) URL.revokeObjectURL(current.url);
      return null;
    });
    setPendingPhotoCaption("");
  }, []);

  useEffect(() => () => {
    clearPendingPhoto();
  }, [clearPendingPhoto]);

  useEffect(() => {
    if (!imagePreview) return;
    const close = (event: KeyboardEvent) => {
      if (event.key === "Escape") { setImagePreview(null); setImagePreviewFullscreen(false); }
    };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [imagePreview]);

  const preparePhotoAttachment = async (file: File | undefined) => {
    setAttachOpen(false);
    setVoiceError("");
    if (!file) return;
    const video = file.type.startsWith("video/");
    if ((!file.type.startsWith("image/") && !video) || file.size > (video ? MAX_CHAT_VIDEO_BYTES : MAX_CHAT_IMAGE_BYTES)) {
      setVoiceError(video ? "Choose an MP4, WebM, or MOV video up to 50 MB (max 2 minutes)." : "Choose a JPG, PNG, WebP, or GIF photo that is 2 MB or smaller.");
      return;
    }
    if (video) {
      const validDuration = await new Promise<boolean>((resolve) => {
        const url = URL.createObjectURL(file);
        const el = document.createElement("video");
        let settled = false;
        const finish = (valid: boolean) => {
          if (settled) return;
          settled = true;
          el.removeAttribute("src");
          el.load();
          URL.revokeObjectURL(url);
          resolve(valid);
        };
        el.preload = "metadata";
        el.onloadedmetadata = () => finish(Number.isFinite(el.duration) && el.duration > 0 && el.duration <= MAX_CHAT_VIDEO_SECONDS);
        el.onerror = () => finish(false);
        el.src = url;
        window.setTimeout(() => finish(false), 10000);
      });
      if (!validDuration) {
        setVoiceError("Videos must be 2 minutes or shorter. Please select a shorter video.");
        return;
      }
    }
    try {
      const dataUrl = await blobToDataUrl(file);
      clearPendingPhoto();
      setPendingPhoto({ file, dataUrl, url: URL.createObjectURL(file) });
    } catch {
      setVoiceError("Photo could not be opened. Try another image.");
    }
  };

  const sendPendingPhoto = async () => {
    if (!activeId || !pendingPhoto || sendingAttachment) return;
    setSendingAttachment(true);
    setVoiceError("");
    nearBottomRef.current = true;
    try {
      const activeReply = replyTarget;
      setReplyTarget(null);
      const video = pendingPhoto.file.type.startsWith("video/");
      await sendMessage({
        productId: pendingProductId,
        messageType: video ? "document" : "image",
        message: pendingPhotoCaption.trim(),
        attachmentDataUrl: pendingPhoto.dataUrl,
        attachmentName: pendingPhoto.file.name,
        attachmentMimeType: pendingPhoto.file.type,
        attachmentSize: pendingPhoto.file.size,
        ...buildReplyPayload(activeReply),
      });
      clearProductContext();
      clearPendingPhoto();
      await Promise.all([loadMessages(), loadConversations()]);
    } catch (err) {
      setVoiceError(err instanceof Error ? err.message : "Photo could not be sent. Try a smaller file.");
    } finally {
      setSendingAttachment(false);
    }
  };

  const stopRecordingTimer = () => {
    if (recordingTimerRef.current) window.clearInterval(recordingTimerRef.current);
    recordingTimerRef.current = null;
  };

  const stopRecordingTracks = () => {
    recordingStreamRef.current?.getTracks().forEach((track) => track.stop());
    recordingStreamRef.current = null;
  };

  const startVoiceRecording = async () => {
    if (!activeId || recording || recordingStartingRef.current) return;
    clearVoicePreview();
    setVoiceError("");
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setVoiceError("Voice recording is not supported in this browser.");
      return;
    }
    recordingStartingRef.current = true;
    try {
      await ensureVoicePermission();
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      recordingStreamRef.current = stream;
      const mimeType = [
        "audio/webm;codecs=opus",
        "audio/webm",
        "audio/mp4",
        "audio/ogg;codecs=opus",
      ].find((type) => MediaRecorder.isTypeSupported(type));
      const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
      recorderRef.current = recorder;
      recordingChunksRef.current = [];
      recordingClockRef.current = new VoiceRecordingClock();
      setRecordingPaused(false);
      sendAfterStopRef.current = false;
      keepRecordingRef.current = true;

      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) recordingChunksRef.current.push(event.data);
        if (recorder.state === "paused") {
          const blob = new Blob(recordingChunksRef.current, { type: recorder.mimeType || "audio/webm" });
          setVoicePreview(current => {
            if (current) URL.revokeObjectURL(current.url);
            return { blob, url: URL.createObjectURL(blob), mimeType: blob.type, durationSeconds: Math.max(1, recordingClockRef.current?.seconds() || 0) };
          });
        }
      };

      recorder.onstop = () => {
        stopRecordingTimer();
        stopRecordingTracks();
        setRecording(false);
        const durationSeconds = Math.max(1, recordingClockRef.current?.seconds() || 0);
        const chunks = recordingChunksRef.current;
        recordingChunksRef.current = [];
        if (!keepRecordingRef.current) return;
        const blob = new Blob(chunks, { type: recorder.mimeType || "audio/webm" });
        if (!blob.size) {
          setVoiceError("Could not capture audio. Please try again.");
          return;
        }
        const preview = { blob, url: URL.createObjectURL(blob), mimeType: blob.type || "audio/webm", durationSeconds };
        setVoicePreview(current => { if (current) URL.revokeObjectURL(current.url); return preview; });
        setRecordingPaused(false);
        if (sendAfterStopRef.current) { sendAfterStopRef.current = false; void sendVoiceNote(preview); }
      };

      recorder.onerror = (event) => {
        keepRecordingRef.current = false;
        stopRecordingTimer();
        stopRecordingTracks();
        setRecording(false);
        setVoiceError(voiceRecordingError((event as Event & { error?: DOMException }).error));
        if (recorder.state !== "inactive") recorder.stop();
      };
      recorder.start();
      setRecording(true);
      setRecordingSeconds(0);
      recordingTimerRef.current = window.setInterval(() => {
        setRecordingSeconds(recordingClockRef.current?.seconds() || 0);
      }, 500);
    } catch (error) {
      stopRecordingTimer();
      stopRecordingTracks();
      setRecording(false);
      setVoiceError(voiceRecordingError(error));
    } finally { recordingStartingRef.current = false; }
  };

  const pauseVoiceRecording = () => {
    const recorder = recorderRef.current;
    if (recorder?.state !== "recording") return;
    recorder.pause();
    recordingClockRef.current?.pause();
    setRecordingPaused(true);
    recorder.requestData();
  };
  const resumeVoiceRecording = () => {
    if (recorderRef.current?.state !== "paused") return;
    recorderRef.current.resume();
    recordingClockRef.current?.resume();
    clearVoicePreview();
    setRecordingPaused(false);
  };
  const finishAndSendVoice = () => {
    if (sendAfterStopRef.current || sendingVoice) return;
    if (recorderRef.current && recorderRef.current.state !== "inactive") {
      sendAfterStopRef.current = true;
      keepRecordingRef.current = true;
      recorderRef.current.stop();
    } else void sendVoiceNote();
  };

  const cancelVoiceRecording = () => {
    keepRecordingRef.current = false;
    sendAfterStopRef.current = false;
    if (recorderRef.current && recorderRef.current.state !== "inactive") recorderRef.current.stop();
    stopRecordingTimer();
    stopRecordingTracks();
    setRecording(false);
    setRecordingSeconds(0);
    setRecordingPaused(false);
    clearVoicePreview();
    setVoiceError("");
  };

  const sendVoiceNote = async (preview = voicePreview) => {
    if (!activeId || !preview || sendingVoice) return;
    setSendingVoice(true);
    setVoiceError("");
    try {
      const activeReply = replyTarget;
      setReplyTarget(null);
      const audioDataUrl = await blobToDataUrl(preview.blob);
      await sendMessage({
        productId: pendingProductId,
        messageType: "voice",
        audioDataUrl,
        audioMimeType: preview.mimeType,
        audioDurationSeconds: preview.durationSeconds,
        ...buildReplyPayload(activeReply),
      });
      clearProductContext();
      clearVoicePreview();
      nearBottomRef.current = true;
      await Promise.all([loadMessages(), loadConversations()]);
    } catch {
      setVoiceError("Voice note could not be sent. Try a shorter recording.");
    } finally {
      setSendingVoice(false);
    }
  };

  const sendAttachment = async (file: File | undefined, messageType: "document") => {
    if (!activeId || !file || sendingAttachment) return;
    setAttachOpen(false);
    setVoiceError("");
    setSendingAttachment(true);
    nearBottomRef.current = true;
    try {
      if (file.size > MAX_CHAT_DOCUMENT_BYTES) {
        setVoiceError("Choose a document that is 3 MB or smaller.");
        return;
      }
      const activeReply = replyTarget;
      setReplyTarget(null);
      const attachmentDataUrl = await blobToDataUrl(file);
      await sendMessage({
        productId: pendingProductId,
        messageType,
        attachmentDataUrl,
        attachmentName: file.name,
        attachmentMimeType: file.type || "application/octet-stream",
        attachmentSize: file.size,
        ...buildReplyPayload(activeReply),
      });
      clearProductContext();
      await Promise.all([loadMessages(), loadConversations()]);
    } catch (err) {
      setVoiceError(err instanceof Error ? err.message : "Attachment could not be sent. Try a smaller file.");
    } finally {
      setSendingAttachment(false);
    }
  };

  const renderMessageBubble = (item: ChatMessage) => {
    if (!active) return null;
    if (item.messageType === "system") {
      return (
        <div className="chat-system-message-row" key={item._id} data-message-id={item._id} role="status">
          <span className="chat-system-message">{item.message}</span>
        </div>
      );
    }
    const isMine = item.senderId === user?.uid;
    const isMenuOpen = menuMessageId === item._id;
    const isReactionTarget = selectedMessages.length === 1 && selectedMessages[0]._id === item._id && !item.deletedForEveryone && !item.deliveryState;
    const isReactionExpanded = reactionPickerMessageId === item._id;
    const groupedReactions = !item.deletedForEveryone && item.reactions?.length
      ? item.reactions.reduce<Array<{ emoji: string; count: number; mine: boolean }>>((acc, entry) => {
          const existing = acc.find((group) => group.emoji === entry.emoji);
          if (existing) {
            existing.count += 1;
            if (entry.userId === user?.uid) existing.mine = true;
          } else {
            acc.push({ emoji: entry.emoji, count: 1, mine: entry.userId === user?.uid });
          }
          return acc;
        }, [])
      : [];
    const canEdit = isMine && !item.deletedForEveryone && !item.deliveryState && (!item.messageType || item.messageType === "text");
    const canCopy = !item.deletedForEveryone && Boolean(item.message);
    const isSwiping = swipeReplyState?.id === item._id;
    const swipeOffset = isSwiping ? swipeReplyState.offset : 0;
    const swipeReady = Math.abs(swipeOffset) >= 48;
    return (
      <article
        className={`${isMine ? "mine" : ""}${item.messageType === "voice" ? " voice-bubble" : ""}${selectedMessageIds.has(item._id) ? " selected" : ""}${isMenuOpen ? " menu-open" : ""}${isSwiping ? " swiping" : ""}${isReactionTarget ? " has-reaction-bar" : ""}${groupedReactions.length ? " has-reactions" : ""}`}
        style={isSwiping ? { transform: `translateX(${swipeOffset}px)` } : undefined}
        key={item._id}
        data-message-id={item._id}
        onMouseDown={() => handleMessageMouseDown(item)}
        onMouseLeave={clearLongPressTimer}
        onMouseUp={(event) => handleMessageMouseUp(item, event)}
        onTouchStart={(event) => handleMessageTouchStart(item, event)}
        onTouchMove={(event) => handleMessageTouchMove(item, event)}
        onTouchCancel={cancelMessageSwipe}
        onTouchEnd={(event) => handleMessageTouchEnd(item, event)}
      >
        {isSwiping && Math.abs(swipeOffset) >= 18 ? (
          <span className={`chat-swipe-reply-hint ${swipeOffset >= 0 ? "from-left" : "from-right"}${swipeReady ? " ready" : ""}`} aria-hidden="true">
            <ReplyOutlinedIcon />
          </span>
        ) : null}
        {isReactionTarget ? (
          <div
            className="chat-reaction-bar"
            role="toolbar"
            aria-label="React to message"
            onClick={(event) => event.stopPropagation()}
            onMouseDown={(event) => event.stopPropagation()}
            onTouchStart={(event) => event.stopPropagation()}
            onTouchEnd={(event) => event.stopPropagation()}
          >
            {QUICK_REACTIONS.map((emoji) => {
              const activeReaction = item.reactions?.some((entry) => entry.userId === user?.uid && entry.emoji === emoji);
              return (
                <button
                  key={emoji}
                  type="button"
                  className={activeReaction ? "active" : ""}
                  aria-label={`React with ${emoji}`}
                  onClick={() => void toggleMessageReaction(item, emoji)}
                >
                  {emoji}
                </button>
              );
            })}
            <button
              type="button"
              className={`chat-reaction-bar-expand${isReactionExpanded ? " active" : ""}`}
              aria-label="More reactions"
              aria-expanded={isReactionExpanded}
              onClick={() => setReactionPickerMessageId((current) => (current === item._id ? null : item._id))}
            >
              <AddOutlinedIcon fontSize="small" />
            </button>
            {isReactionExpanded ? (
              <div className="chat-reaction-more-picker" role="dialog" aria-label="Choose a reaction emoji">
                {CHAT_EMOJIS.map((emoji) => (
                  <button
                    key={emoji}
                    type="button"
                    aria-label={`React with ${emoji}`}
                    onClick={() => void toggleMessageReaction(item, emoji)}
                  >
                    {emoji}
                  </button>
                ))}
              </div>
            ) : null}
          </div>
        ) : null}
        {!item.deletedForEveryone && item.productContextExplicit && item.productId && item.productTitle ? <Link className="chat-message-product" to={`/product/${item.productId}`}>
          {item.productImage ? <img src={item.productImage} alt="" /> : <ImageOutlinedIcon />}
          <span><small>About this product</small><strong>{item.productTitle}</strong></span>
        </Link> : null}
        {!item.deletedForEveryone && item.replyTo && (item.replyTo.messageId || item.replyTo.message || item.replyTo.senderName) ? (
          <button
            type="button"
            className="chat-message-reply-quote"
            onClick={(event) => {
              event.stopPropagation();
              if (item.replyTo?.messageId) scrollToQuotedMessage(item.replyTo.messageId);
            }}
          >
            <strong>{item.replyTo.senderId === user?.uid ? "You" : item.replyTo.senderName || (active.contextType === "group" ? "Member" : getConversationName(active, user?.uid))}</strong>
            <span>{item.replyTo.message || "Message"}</span>
          </button>
        ) : null}
        {active?.contextType === "group" && !isMine && !item.deletedForEveryone ? (
          <strong className="chat-group-sender-name" data-sender-color={getSenderColorIndex(item.senderId)}>{item.senderName || "Member"}</strong>
        ) : null}
        {item.deletedForEveryone ? <p className="chat-deleted-message">This message was deleted.</p> : item.messageType === "voice" ? (
          <VoiceMessagePlayer message={item} owner={user?.uid || ""} mine={isMine} avatar={isMine ? user?.avatar : (active.contextType === "group" ? "" : active.profileImage)} name={isMine ? user?.displayName || "You" : (active.contextType === "group" ? (item.senderName || "Member") : getConversationName(active, user?.uid))} />
        ) : ["image", "document"].includes(item.messageType || "") && (item.mediaAvailable || item.attachmentDataUrl || item.attachmentUrl) ? (
          <ChatMessageAttachment message={item} owner={user?.uid || ""} onImage={url => setImagePreview({ src: url, caption: item.message, message: item })} onLoad={restoreChatViewport} uploadPercent={uploadProgress[item.clientMessageId || ""]} onRetry={() => retryMessage(item)} onCancel={() => cancelMessage(item)} />
        ) : (
          isFounderWelcomeMessage(active, item, user?.uid || "")
            ? <FounderWelcomeMessage text={item.message || "Message"} links={item.linkLabels} />
            : <p><ChatMessageText text={item.message || "Message"} links={item.linkLabels} /></p>
        )}
        <small className="chat-message-meta">
          {item.editedAt && !item.deletedForEveryone ? <span className="chat-message-edited">Edited</span> : null}
          <time>{new Date(item.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</time>
          {isMine ? <MessageDeliveryStatus message={item} onRetry={() => retryMessage(item)} /> : null}
        </small>
        {copiedMessageId === item._id ? <span className="chat-message-copied-badge" role="status">Copied</span> : null}
        {!item.deletedForEveryone ? (
          <div className="chat-message-menu-wrap" onClick={(event) => event.stopPropagation()} onMouseDown={(event) => event.stopPropagation()} onTouchStart={(event) => event.stopPropagation()} onTouchEnd={(event) => event.stopPropagation()}>
            <button
              type="button"
              className="chat-message-menu-trigger"
              onClick={() => setMenuMessageId((current) => (current === item._id ? null : item._id))}
              aria-label="Message options"
              aria-expanded={isMenuOpen}
              aria-haspopup="menu"
            >
              <KeyboardArrowDownOutlinedIcon />
            </button>
            {isMenuOpen ? (
              <div className="chat-message-dropdown" role="menu" aria-label="Message actions">
                {!item.deliveryState ? (
                  <div className="chat-message-dropdown-reactions" role="group" aria-label="Quick reactions">
                    {QUICK_REACTIONS.map((emoji) => {
                      const activeReaction = item.reactions?.some((entry) => entry.userId === user?.uid && entry.emoji === emoji);
                      return (
                        <button
                          key={emoji}
                          type="button"
                          className={activeReaction ? "active" : ""}
                          aria-label={`React with ${emoji}`}
                          onClick={() => void toggleMessageReaction(item, emoji)}
                        >
                          {emoji}
                        </button>
                      );
                    })}
                  </div>
                ) : null}
                {!item.deliveryState ? <button type="button" role="menuitem" onClick={() => startReplyToMessage(item)}>Reply</button> : null}
                {canCopy ? <button type="button" role="menuitem" onClick={() => void copyMessageText(item)}>Copy</button> : null}
                <button type="button" role="menuitem" onClick={() => void shareMessageItem(item)}>Share</button>
                {canEdit ? <button type="button" role="menuitem" onClick={() => startEditMessage(item)}>Edit</button> : null}
                {!item.deliveryState ? <button type="button" role="menuitem" className="danger" onClick={() => { setMenuMessageId(null); setDeleteTarget(item); }}>Delete</button> : null}
              </div>
            ) : null}
          </div>
        ) : null}
        {groupedReactions.length ? (
          <div
            className="chat-message-reactions"
            aria-label="Message reactions"
            onClick={(event) => event.stopPropagation()}
            onMouseDown={(event) => event.stopPropagation()}
            onTouchStart={(event) => event.stopPropagation()}
            onTouchEnd={(event) => event.stopPropagation()}
          >
            {groupedReactions.map((reaction) => (
              <button
                key={reaction.emoji}
                type="button"
                className={reaction.mine ? "mine" : ""}
                aria-label={`${reaction.emoji} ${reaction.count}`}
                onClick={() => void toggleMessageReaction(item, reaction.emoji)}
              >
                <span>{reaction.emoji}</span>
                {reaction.count > 1 ? <b>{reaction.count}</b> : null}
              </button>
            ))}
          </div>
        ) : null}
      </article>
    );
  };

  const renderChatHeaderActions = () => {
    if (!active) return null;
    const single = selectedMessages.length === 1 ? selectedMessages[0] : null;
    const canReply = Boolean(single && !single.deliveryState && !single.deletedForEveryone);
    const canCopy = Boolean(single && single.message?.trim() && single.messageType !== "voice" && !single.deletedForEveryone);
    const canEdit = Boolean(
      single &&
        single.senderId === user?.uid &&
        !single.deliveryState &&
        single.messageType !== "voice" &&
        !single.deletedForEveryone &&
        Date.now() - new Date(single.createdAt).getTime() <= 15 * 60 * 1000,
    );
    const canShare = Boolean(single && !single.deletedForEveryone);
    return (
      <div className="chat-header-actions">
        {selectedMessages.length ? (
          <>
            <span className="chat-selection-pill">
              {selectedMessages.length} selected
              <button
                type="button"
                onClick={() => { setSelectedMessageIds(new Set()); setMoreOpen(false); }}
                aria-label="Clear selection"
              >
                <CloseOutlinedIcon />
              </button>
            </span>
            {canShare && single ? (
              <button
                type="button"
                className="chat-header-share-btn"
                onClick={() => { setMoreOpen(false); setSelectedMessageIds(new Set()); void shareMessageItem(single); }}
                aria-label="Share message"
                title="Share"
              >
                <ShareOutlinedIcon />
              </button>
            ) : null}
          </>
        ) : (
          <button type="button" onClick={() => setReportOpen(true)} aria-label="Report conversation" title="Report conversation">
            <FlagOutlinedIcon />
          </button>
        )}
        <button type="button" onClick={() => setMoreOpen((open) => !open)} aria-expanded={moreOpen} aria-haspopup="menu" aria-label="More options">
          <MoreVertOutlinedIcon />
        </button>
        {moreOpen ? (
          <div className="chat-more-menu" role="menu" aria-label={selectedMessages.length ? "Selected message actions" : "Conversation options"}>
            {selectedMessages.length ? (
              <>
                {canReply && single ? (
                  <button type="button" role="menuitem" disabled={deletingMessage} onClick={() => { setMoreOpen(false); setSelectedMessageIds(new Set()); startReplyToMessage(single); }}>
                    Reply
                  </button>
                ) : null}
                {canCopy && single ? (
                  <button type="button" role="menuitem" disabled={deletingMessage} onClick={() => { setMoreOpen(false); setSelectedMessageIds(new Set()); void copyMessageText(single); }}>
                    Copy
                  </button>
                ) : null}
                {canShare && single ? (
                  <button type="button" role="menuitem" disabled={deletingMessage} onClick={() => { setMoreOpen(false); setSelectedMessageIds(new Set()); void shareMessageItem(single); }}>
                    Share
                  </button>
                ) : null}
                {canEdit && single ? (
                  <button type="button" role="menuitem" disabled={deletingMessage} onClick={() => { setMoreOpen(false); setSelectedMessageIds(new Set()); startEditMessage(single); }}>
                    Edit
                  </button>
                ) : null}
                <button type="button" role="menuitem" className="danger" disabled={deletingMessage} onClick={() => { setMoreOpen(false); void deleteSelectedMessages("me"); }}>
                  Delete for me
                </button>
                {canDeleteSelectedForEveryone ? (
                  <button type="button" role="menuitem" className="danger" disabled={deletingMessage} onClick={() => { setMoreOpen(false); void deleteSelectedMessages("everyone"); }}>
                    Delete for everyone
                  </button>
                ) : null}
                <button type="button" role="menuitem" disabled={deletingMessage} onClick={() => { setMoreOpen(false); setSelectedMessageIds(new Set()); }}>
                  Cancel
                </button>
              </>
            ) : (
              <>
                {active.contextType === "group" && active.groupId ? (
                  <button type="button" role="menuitem" onClick={() => { setMoreOpen(false); setGroupInfoOpen(true); }}>Group info</button>
                ) : (
                  <>
                    <Link to={`/seller/${active.participantId || (active.sellerId === user?.uid ? active.buyerId : active.sellerId)}`}>View profile</Link>
                    {active.productId ? <Link to={`/product/${active.productId}`}>View product</Link> : null}
                  </>
                )}
                <button type="button" onClick={() => void archiveConversation(active._id, !active.archived)}>{active.archived ? "Unarchive" : "Archive conversation"}</button>
              </>
            )}
          </div>
        ) : null}
      </div>
    );
  };

  const renderSelectionActionSheet = () => null;

  const renderComposer = () => {
    return (
    <div className={`chat-composer-dock${composerExpanded ? " is-expanded" : ""}`}>
      {replyTarget || editTarget ? (
        <div className="chat-composer-context" role="status" aria-label={editTarget ? "Editing message" : "Replying to message"}>
          <div>
            <strong>{editTarget ? "Editing message" : `Replying to ${replyTarget ? getMessageSenderName(replyTarget) : "User"}`}</strong>
            <span>{editTarget ? editTarget.message : replyTarget ? formatReplyPreview(replyTarget) : "Message"}</span>
          </div>
          <button
            type="button"
            aria-label={editTarget ? "Cancel edit" : "Cancel reply"}
            onClick={() => {
              if (editTarget) {
                setEditTarget(null);
                setText("");
              } else {
                setReplyTarget(null);
              }
            }}
          >
            <CloseOutlinedIcon />
          </button>
        </div>
      ) : null}
      <form onSubmit={send}>
        <input ref={documentInputRef} className="chat-file-input" type="file" accept=".pdf,.doc,.docx,.txt,.csv,.xls,.xlsx,.ppt,.pptx,.zip,.json,application/pdf,text/plain,text/csv,application/json,application/zip,application/msword,application/vnd.openxmlformats-officedocument.wordprocessingml.document,application/vnd.ms-excel,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-powerpoint,application/vnd.openxmlformats-officedocument.presentationml.presentation" onChange={(event) => { void sendAttachment(event.target.files?.[0], "document"); event.currentTarget.value = ""; }} />
        <textarea ref={composerInputRef} className="chat-composer-multiline" rows={1} value={text} onChange={(event) => handleTextChange(event.target.value)} maxLength={1000} placeholder={editTarget ? "Edit message..." : "Message..."} aria-label="Message" />
        <div className="chat-composer-controls">
        <button type="button" onClick={() => setEmojiOpen((open) => !open)} aria-label="Emoji">
          <SentimentSatisfiedAltOutlinedIcon />
        </button>
        
        {!editTarget ? (
          <button type="button" onClick={() => setAttachOpen(true)} aria-label="Attach file">
            <AttachFileOutlinedIcon />
          </button>
        ) : null}
        <button
          type="button"
          className="chat-composer-expand"
          onPointerDown={(event) => event.preventDefault()}
          onClick={() => toggleComposer(!composerExpanded)}
          aria-label={composerExpanded ? "Collapse message editor" : "Expand message editor"}
          aria-expanded={composerExpanded}
          title={composerExpanded ? "Collapse" : "Expand"}
        >
          <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d={composerExpanded ? "M4 20l6-6m-6 0h6v6M20 4l-6 6m0-6v6h6" : "M10 14l-6 6m0-6v6h6M14 10l6-6m-6 0h6v6"} /></svg>
        </button>
        <button
          type={composerExpanded || text.trim() || editTarget ? "submit" : "button"}
          className="chat-send-button"
          disabled={savingEdit || (composerExpanded && !text.trim())}
          onClick={composerExpanded || text.trim() || editTarget ? undefined : startVoiceRecording}
          aria-label={editTarget ? "Save edited message" : composerExpanded || text.trim() ? "Send" : "Record voice note"}
        >
          {composerExpanded || text.trim() || editTarget ? (composerExpanded ? <svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 19V5m-7 7 7-7 7 7" /></svg> : <SendOutlinedIcon />) : <MicNoneOutlinedIcon />}
        </button>
        </div>
      </form>
    </div>
    );
  };

  return (
    <main className={`private-page messages-page ${selectedId ? "conversation-selected" : ""}`} aria-label="SMAJ PI HUB Messages">
      {!chatFullscreen ? <header className="messages-inbox-header">
        <button type="button" className="messages-header-back" onClick={() => {
          navigate("/community/feed", { replace: true });
        }} aria-label="Back">
          <ArrowBackOutlinedIcon />
        </button>
        <label className="conversation-search">
          <SearchOutlinedIcon />
          <input value={conversationSearch} onChange={(event) => setConversationSearch(event.target.value)} placeholder="Search messages" aria-label="Search messages" />
        </label>
        <button type="button" className="messages-header-menu" onClick={() => setHeaderMenuOpen(true)} aria-label="Messages menu">
          <MoreVertOutlinedIcon />
        </button>
      </header> : null}
      <section className="messages-layout rich">
        <aside ref={conversationListRef} className="conversation-list">
          <nav className="messages-filter-tabs" aria-label="Conversation filters">
            {([
              ["all", "All"],
              ["store", "Store"],
              ["jobs", "Jobs"],
              ["unread", "Unread"],
              ["drafts", "Drafts"],
              ["archived", "Archived"],
            ] as const).map(([filter, label]) => (
              <button key={filter} type="button" className={inboxFilter === filter ? "active" : ""} aria-pressed={inboxFilter === filter} onClick={() => setInboxFilter(filter)}>{label}</button>
            ))}
            {manageConversations ? <button type="button" className="messages-manage-done" onClick={() => { setManageConversations(false); setSelectedConversationIds(new Set()); }}>Done</button> : null}
          </nav>
          {loadingConversations ? <PrivateSkeleton variant="messages" count={6} /> : inboxError && !conversations.length ? <div className="chat-history-error" role="status">Chats could not load.<button type="button" onClick={() => void loadConversations()}>Retry</button></div> : filteredConversations.length ? (
            filteredConversations.map((item) => (
              <button
                className={`${item._id === activeId ? "active" : ""}${selectedConversationIds.has(item._id) ? " selected" : ""}`}
                key={item._id}
                data-conversation-id={item._id}
                aria-pressed={selectedConversationIds.has(item._id)}
                onPointerDown={() => warmQueue.current?.enqueue([item._id], true)}
                onFocus={() => warmQueue.current?.enqueue([item._id], true)}
                onClick={() => {
                  if (manageConversations) { toggleSelectedConversation(item); return; }
                  if (selectedConversationIds.size > 0 || conversationLongPressTriggeredRef.current) return;
                  flushSync(() => setParams({ conversation: item._id }, { replace: true }));
                }}
                onMouseDown={() => handleConversationMouseDown(item)}
                onMouseLeave={clearConversationLongPressTimer}
                onMouseUp={(event) => handleConversationMouseUp(item, event)}
                onTouchStart={() => handleConversationTouchStart(item)}
                onTouchCancel={clearConversationLongPressTimer}
                onTouchEnd={(event) => handleConversationTouchEnd(item, event)}
              >
                <span className="conversation-avatar">
                  <UserAvatarFrame name={item.participantName || "Pi user"} image={item.profileImage} frame={item.avatarFrame} size={40} />
                  {item.contextType === "group" ? null : <i className={isConversationOnline(item) ? "online" : "offline"} />}
                </span>
                <div>
                  <strong className="conversation-name">{getConversationName(item, user?.uid)}{item.contextType === "group" ? null : <TrustBadge userId={item.participantId || (item.buyerId === user?.uid ? item.sellerId : item.buyerId)} />}</strong>
                  <p className="conversation-meta-line">{/^Voice (message|note)/.test(item.lastMessage || "") ? <><MicNoneOutlinedIcon aria-hidden="true" />{item.lastMessage}</> : getConversationMeta(item, user?.uid)}</p>
                  <small>{item.contextType === "group" ? (item.memberCount ? `${item.memberCount} members` : "Group") : formatLastSeen(item)}</small>
                </div>
                {user?.uid && item.unreadBy?.includes(user.uid) ? <b aria-label={`${item.unreadCount || 1} unread messages`}>{(item.unreadCount || 1) > 99 ? "99+" : item.unreadCount || 1}</b> : null}
                {manageConversations ? <span className={`messages-select-indicator${selectedConversationIds.has(item._id) ? " selected" : ""}`} aria-hidden="true">{selectedConversationIds.has(item._id) ? "✓" : ""}</span> : null}
              </button>
            ))
          ) : (
            <div className="private-state compact">
              <h3>{conversations.length ? "No conversations found" : "No conversations yet"}</h3>
              <p>{inboxFilter === "unread" ? "You are all caught up." : inboxFilter === "drafts" ? "Unsent messages will appear here." : "Start a chat from a product page, job listing or user profile."}</p>
              {!conversations.length ? <Link className="private-secondary-button messages-empty-browse" to="/store">Browse Products</Link> : null}
            </div>
          )}
          {manageConversations ? <div className="conversation-selection-sheet" role="toolbar" aria-label="Selected conversations"><strong>{selectedConversations.length} selected</strong><button type="button" disabled={!selectedConversations.length || deletingConversations} onClick={() => void markSelectedConversationsUnread()}>Mark unread</button><button type="button" disabled={!selectedConversations.length || deletingConversations} onClick={() => void archiveSelectedConversations(inboxFilter !== "archived")}>{inboxFilter === "archived" ? "Unarchive" : "Archive"}</button><button type="button" className="conversation-delete-button" disabled={!selectedConversations.length || deletingConversations} onClick={() => void deleteSelectedConversations()}>{deletingConversations ? "Deleting…" : "Delete"}</button><button type="button" disabled={deletingConversations} onClick={() => { setSelectedConversationIds(new Set()); setManageConversations(false); setConversationActionError(""); }}>Cancel</button>{conversationActionError ? <span className="conversation-selection-error" role="alert">{conversationActionError}</span> : null}</div> : null}
        </aside>
        {!chatFullscreen ? <div className="messages-empty-chat" role="status"><strong>Choose a conversation</strong><p>Your messages will appear here.</p></div> : null}
        {chatFullscreen && active ? createPortal(
          <div key={activeId} ref={chatPanelRef} className="chat-panel chat-panel-fullscreen" role="dialog" aria-modal="true" aria-label="Chat">
            {active ? (
              <>
                <header className={selectedMessages.length ? "has-selection" : undefined}>
                  <button className="chat-mobile-back" onClick={() => { saveChatViewport(); flushSync(() => setParams({}, { replace: true })); }} aria-label="Back to messages">
                    <ArrowBackOutlinedIcon />
                  </button>
                  <div
                    className="chat-person"
                    role={active.contextType === "group" && active.groupId ? "button" : undefined}
                    tabIndex={active.contextType === "group" && active.groupId ? 0 : undefined}
                    onClick={() => { if (active.contextType === "group" && active.groupId) setGroupInfoOpen(true); }}
                    onKeyDown={(event) => { if (active.contextType === "group" && active.groupId && (event.key === "Enter" || event.key === " ")) { event.preventDefault(); setGroupInfoOpen(true); } }}
                  >
                    <span className="conversation-avatar">
                      <UserAvatarFrame name={active.participantName || "Pi user"} image={active.profileImage} frame={active.avatarFrame} size={40} />
                      {active.contextType === "group" ? null : <i className={isConversationOnline(active) ? "online" : "offline"} />}
                    </span>
                    <div>
                      <strong className="conversation-name">
                        {getConversationName(active, user?.uid)}
                        {active.contextType === "group" ? null : (
                          <TrustBadge userId={active.participantId || (active.buyerId === user?.uid ? active.sellerId : active.buyerId)} />
                        )}
                      </strong>
                      <small>
                        {active.contextType === "group"
                          ? (active.typing ? "Someone is typing..." : `${active.memberCount || active.participants?.length || 0} members`)
                          : (active.typing ? "Typing..." : connectionState === "live" ? formatLastSeen(active) : connectionState === "offline" ? "Offline" : "Connecting...")}
                      </small>
                    </div>
                  </div>
                  {renderChatHeaderActions()}
                  <div className="chat-product-preview">
                    {active.productImage ? <img src={active.productImage} alt="" /> : null}
                    <span>
                      <strong>{active.productTitle}</strong>
                      <small>Marketplace conversation</small>
                    </span>
                  </div>
                </header>
                <div className="chat-messages" ref={chatMessagesRef} onScroll={handleChatScroll} onClick={handleChatMessagesClick}>
                  {historyError ? <div className="chat-history-error" role="status">{historyError}<button type="button" onClick={() => void (historyError.startsWith("Earlier") ? loadOlder() : loadMessages())}>Retry</button></div> : null}
                  {historyCursor ? <button type="button" className="chat-history-more" disabled={loadingOlder} onClick={() => void loadOlder()}>{loadingOlder ? "Loading earlier messages..." : "Earlier messages"}</button> : null}
                  <div className="chat-product-mobile" hidden={!pendingProductId}>
                    {active.productImage ? <img src={active.productImage} alt="" /> : null}
                    <div>
                      <strong>{active.productTitle}</strong>
                      <span>Marketplace product</span>
                    </div>
                  </div>
                  {!historyError && !activeId?.startsWith("draft:") && (loadingMessages || loadedMessageId !== activeId) && !visibleMessages.length ? (
                    <div className="chat-initial-loading" role="status">Loading messages...</div>
                  ) : (
                    <>
                      {visibleMessages.map((item) => renderMessageBubble(item))}
                      {active.typing ? <div className="typing-indicator" role="status"><span aria-hidden="true"><i/><i/><i/></span>Typing...</div> : null}
                    </>
                  )}
                </div>
                {showScrollBottom ? (
                  <button type="button" className="chat-scroll-bottom" onClick={() => scrollToBottom()} aria-label="Scroll to newest message">
                    <KeyboardArrowDownOutlinedIcon />
                  </button>
                ) : null}
                {recording || voicePreview ? (
                  <VoiceNoteComposer recording={recording} paused={recordingPaused} seconds={recording ? recordingSeconds : voicePreview?.durationSeconds || 0} previewUrl={voicePreview?.url} busy={sendingVoice} onPause={pauseVoiceRecording} onResume={resumeVoiceRecording} onDelete={cancelVoiceRecording} onSend={finishAndSendVoice} />
                ) : (
                  renderComposer()
                )}
                {emojiOpen ? <div className="chat-emoji-picker" role="dialog" aria-label="Choose an emoji">{CHAT_EMOJIS.map((emoji) => <button key={emoji} type="button" onClick={() => { setText((current) => `${current}${emoji}`); setEmojiOpen(false); window.setTimeout(() => composerInputRef.current?.focus(), 0); }}>{emoji}</button>)}</div> : null}
                {pendingPhoto ? <div className="chat-photo-composer" role="dialog" aria-modal="true" aria-label="Attachment preview"><header><strong>{pendingPhoto.file.type.startsWith("video/") ? "Send video" : "Send photo"}</strong><button type="button" onClick={clearPendingPhoto} aria-label="Close attachment preview"><CloseOutlinedIcon /></button></header>{pendingPhoto.file.type.startsWith("video/") ? <video src={pendingPhoto.url} controls playsInline preload="metadata" /> : <img src={pendingPhoto.url} alt="Selected photo preview" />}<div><input value={pendingPhotoCaption} maxLength={1000} onChange={(event) => setPendingPhotoCaption(event.target.value)} placeholder="Write a message..." /><button type="button" className="chat-send-button" disabled={sendingAttachment} onClick={() => void sendPendingPhoto()} aria-label="Send attachment"><SendOutlinedIcon /></button></div></div> : null}
                {attachOpen ? <ChatAttachmentSheet onClose={() => setAttachOpen(false)} onChoose={file => void preparePhotoAttachment(file)} onDocument={() => { setAttachOpen(false); documentInputRef.current?.click(); }} busy={sendingAttachment} /> : null}
                {reportOpen ? <div className="chat-action-sheet" role="dialog" aria-modal="true" aria-label="Report conversation"><strong>Report conversation</strong><select value={reportReason} onChange={(event) => setReportReason(event.target.value)}><option>Spam or scam</option><option>Harassment</option><option>Unsafe payment request</option><option>Misleading product information</option><option>Other</option></select><button type="button" className="chat-report-submit" onClick={() => void submitConversationReport()}>Submit report</button><button type="button" onClick={() => setReportOpen(false)}>Cancel</button></div> : null}
                {renderSelectionActionSheet()}
                {deleteTarget && !selectedMessages.length ? <div className="chat-action-sheet" role="dialog" aria-modal="true" aria-label="Delete message"><strong>Delete message</strong><button type="button" disabled={deletingMessage} onClick={() => void deleteMessage("me")}>Delete for me</button>{deleteTarget.senderId === user?.uid && Date.now() - new Date(deleteTarget.createdAt).getTime() <= 15 * 60 * 1000 ? <button type="button" className="chat-delete-everyone" disabled={deletingMessage} onClick={() => void deleteMessage("everyone")}>Delete for everyone</button> : null}<button type="button" disabled={deletingMessage} onClick={() => setDeleteTarget(null)}>Cancel</button></div> : null}
                {voiceError ? <p className="voice-recorder-error">{voiceError}</p> : null}
              </>
            ) : (
              <div className="private-state">Select a conversation.</div>
            )}
          </div>,
          document.body
        ) : (
          <div className="chat-panel chat-panel-inline">
            {active ? (
              <>
                <header className={selectedMessages.length ? "has-selection" : undefined}>
                  <button className="chat-mobile-back" onClick={() => setParams({}, { replace: true })} aria-label="Back to messages">
                    <ArrowBackOutlinedIcon />
                  </button>
                  <div
                    className="chat-person"
                    role={active.contextType === "group" && active.groupId ? "button" : undefined}
                    tabIndex={active.contextType === "group" && active.groupId ? 0 : undefined}
                    onClick={() => { if (active.contextType === "group" && active.groupId) setGroupInfoOpen(true); }}
                    onKeyDown={(event) => { if (active.contextType === "group" && active.groupId && (event.key === "Enter" || event.key === " ")) { event.preventDefault(); setGroupInfoOpen(true); } }}
                  >
                    <span className="conversation-avatar">
                      <UserAvatarFrame name={active.participantName || "Pi user"} image={active.profileImage} frame={active.avatarFrame} size={40} />
                      {active.contextType === "group" ? null : <i className={isConversationOnline(active) ? "online" : "offline"} />}
                    </span>
                    <div>
                      <strong className="conversation-name">
                        {getConversationName(active, user?.uid)}
                        {active.contextType === "group" ? null : (
                          <TrustBadge userId={active.participantId || (active.buyerId === user?.uid ? active.sellerId : active.buyerId)} />
                        )}
                      </strong>
                      <small>
                        {active.contextType === "group"
                          ? (active.typing ? "Someone is typing..." : `${active.memberCount || active.participants?.length || 0} members`)
                          : (active.typing ? "Typing..." : connectionState === "live" ? formatLastSeen(active) : connectionState === "offline" ? "Offline" : "Connecting...")}
                      </small>
                    </div>
                  </div>
                  {renderChatHeaderActions()}
                  <div className="chat-product-preview">
                    {active.productImage ? <img src={active.productImage} alt="" /> : null}
                    <span>
                      <strong>{active.productTitle}</strong>
                      <small>Marketplace conversation</small>
                    </span>
                  </div>
                </header>
                <div className="chat-messages" ref={chatMessagesRef} onScroll={handleChatScroll} onClick={handleChatMessagesClick}>
                  {historyError ? <div className="chat-history-error" role="status">{historyError}<button type="button" onClick={() => void (historyError.startsWith("Earlier") ? loadOlder() : loadMessages())}>Retry</button></div> : null}
                  {historyCursor ? <button type="button" className="chat-history-more" disabled={loadingOlder} onClick={() => void loadOlder()}>{loadingOlder ? "Loading earlier messages..." : "Earlier messages"}</button> : null}
                  <div className="chat-product-mobile" hidden={!pendingProductId}>
                    {active.productImage ? <img src={active.productImage} alt="" /> : null}
                    <div>
                      <strong>{active.productTitle}</strong>
                      <span>Marketplace product</span>
                    </div>
                  </div>
                  {!historyError && !activeId?.startsWith("draft:") && (loadingMessages || loadedMessageId !== activeId) && !visibleMessages.length ? (
                    <div className="chat-initial-loading" role="status">Loading messages...</div>
                  ) : (
                    <>
                      {visibleMessages.map((item) => renderMessageBubble(item))}
                      {active.typing ? <div className="typing-indicator" role="status"><span aria-hidden="true"><i/><i/><i/></span>Typing...</div> : null}
                    </>
                  )}
                </div>
                {showScrollBottom ? (
                  <button type="button" className="chat-scroll-bottom" onClick={() => scrollToBottom()} aria-label="Scroll to newest message">
                    <KeyboardArrowDownOutlinedIcon />
                  </button>
                ) : null}
                {recording || voicePreview ? (
                  <VoiceNoteComposer recording={recording} paused={recordingPaused} seconds={recording ? recordingSeconds : voicePreview?.durationSeconds || 0} previewUrl={voicePreview?.url} busy={sendingVoice} onPause={pauseVoiceRecording} onResume={resumeVoiceRecording} onDelete={cancelVoiceRecording} onSend={finishAndSendVoice} />
                ) : (
                  renderComposer()
                )}
                {emojiOpen ? <div className="chat-emoji-picker" role="dialog" aria-label="Choose an emoji">{CHAT_EMOJIS.map((emoji) => <button key={emoji} type="button" onClick={() => { setText((current) => `${current}${emoji}`); setEmojiOpen(false); window.setTimeout(() => composerInputRef.current?.focus(), 0); }}>{emoji}</button>)}</div> : null}
                {pendingPhoto ? <div className="chat-photo-composer" role="dialog" aria-modal="true" aria-label="Attachment preview"><header><strong>{pendingPhoto.file.type.startsWith("video/") ? "Send video" : "Send photo"}</strong><button type="button" onClick={clearPendingPhoto} aria-label="Close attachment preview"><CloseOutlinedIcon /></button></header>{pendingPhoto.file.type.startsWith("video/") ? <video src={pendingPhoto.url} controls playsInline preload="metadata" /> : <img src={pendingPhoto.url} alt="Selected photo preview" />}<div><input value={pendingPhotoCaption} maxLength={1000} onChange={(event) => setPendingPhotoCaption(event.target.value)} placeholder="Write a message..." /><button type="button" className="chat-send-button" disabled={sendingAttachment} onClick={() => void sendPendingPhoto()} aria-label="Send attachment"><SendOutlinedIcon /></button></div></div> : null}
                {attachOpen ? <ChatAttachmentSheet onClose={() => setAttachOpen(false)} onChoose={file => void preparePhotoAttachment(file)} onDocument={() => { setAttachOpen(false); documentInputRef.current?.click(); }} busy={sendingAttachment} /> : null}
                {reportOpen ? <div className="chat-action-sheet" role="dialog" aria-modal="true" aria-label="Report conversation"><strong>Report conversation</strong><select value={reportReason} onChange={(event) => setReportReason(event.target.value)}><option>Spam or scam</option><option>Harassment</option><option>Unsafe payment request</option><option>Misleading product information</option><option>Other</option></select><button type="button" className="chat-report-submit" onClick={() => void submitConversationReport()}>Submit report</button><button type="button" onClick={() => setReportOpen(false)}>Cancel</button></div> : null}
                {renderSelectionActionSheet()}
                {deleteTarget && !selectedMessages.length ? <div className="chat-action-sheet" role="dialog" aria-modal="true" aria-label="Delete message"><strong>Delete message</strong><button type="button" disabled={deletingMessage} onClick={() => void deleteMessage("me")}>Delete for me</button>{deleteTarget.senderId === user?.uid && Date.now() - new Date(deleteTarget.createdAt).getTime() <= 15 * 60 * 1000 ? <button type="button" className="chat-delete-everyone" disabled={deletingMessage} onClick={() => void deleteMessage("everyone")}>Delete for everyone</button> : null}<button type="button" disabled={deletingMessage} onClick={() => setDeleteTarget(null)}>Cancel</button></div> : null}
                {voiceError ? <p className="voice-recorder-error">{voiceError}</p> : null}
              </>
            ) : (
              <div className="private-state">Select a conversation.</div>
            )}
          </div>
        )}
      </section>
      {!chatFullscreen && !manageConversations ? <button type="button" className="messages-compose-fab" onClick={() => { setComposeOpen(true); setComposeError(""); }} aria-label="Compose message" title="New message">
        <AddOutlinedIcon />
      </button> : null}
      {headerMenuOpen ? <div className="messages-sheet-backdrop" role="presentation" onClick={() => setHeaderMenuOpen(false)}>
        <section className="messages-bottom-sheet" role="dialog" aria-modal="true" aria-label="Messages options" onClick={event => event.stopPropagation()}>
          <div className="messages-sheet-grip" />
          <h2>Messages</h2>
          <button type="button" onClick={() => { setHeaderMenuOpen(false); setNewGroupOpen(true); }}>New group</button>
          <button type="button" onClick={() => { setManageConversations(true); setSelectedConversationIds(new Set()); setHeaderMenuOpen(false); }}>Manage conversations</button>
          <button type="button" onClick={() => { setMessagingSheet("away"); setHeaderMenuOpen(false); }}>Set away message</button>
          <button type="button" onClick={() => { setMessagingSheet("settings"); setHeaderMenuOpen(false); }}>Manage settings</button>
          <button type="button" className="messages-sheet-cancel" onClick={() => setHeaderMenuOpen(false)}>Cancel</button>
        </section>
      </div> : null}
      {composeOpen ? <div className="messages-sheet-backdrop" role="presentation" onClick={() => setComposeOpen(false)}>
        <section className="messages-bottom-sheet messages-compose-sheet" role="dialog" aria-modal="true" aria-label="Compose a message" onClick={event => event.stopPropagation()}>
          <div className="messages-sheet-grip" />
          <h2>New message</h2>
          <button
            type="button"
            className="messages-new-group-entry"
            onClick={() => { setComposeOpen(false); setNewGroupOpen(true); }}
          >
            <span className="messages-new-group-entry-icon" aria-hidden="true">
              <GroupAddOutlinedIcon fontSize="small" />
            </span>
            <span className="messages-new-group-entry-copy">
              <strong>New group</strong>
              <small>Create a group chat with SMAJ members</small>
            </span>
          </button>
          <label className="conversation-search">
            <SearchOutlinedIcon />
            <input autoFocus value={composeSearch} onChange={event => setComposeSearch(event.target.value)} placeholder="Find someone to message" aria-label="Find someone to message" />
          </label>
          {composeLoading ? <p role="status">Searching…</p> : null}
          {composeError ? <p className="messages-preferences-error" role="alert">{composeError}</p> : null}
          <div className="messages-compose-results">
            {composeUsers.map(recipient => <button key={recipient.uid} type="button" onClick={() => startConversationWith(recipient)}>
              <span>{recipient.avatar ? <img src={recipient.avatar} alt="" /> : <UserAvatarFrame name={recipient.displayName} size={40} />}</span>
              <strong>{recipient.displayName}</strong>
              <span>Message</span>
            </button>)}
          </div>
          {!composeLoading && !composeError && composeSearch.trim().length >= 2 && !composeUsers.length ? <p>No available accounts found.</p> : null}
          <button type="button" className="messages-sheet-cancel" onClick={() => setComposeOpen(false)}>Cancel</button>
        </section>
      </div> : null}
      {newGroupOpen ? (
        <NewGroupSheet
          viewerId={user?.uid}
          viewerName={user?.displayName || user?.username || "You"}
          viewerAvatar={user?.avatar}
          onClose={() => setNewGroupOpen(false)}
          onCreated={(conversation) => {
            const rich: RichConversation = {
              ...conversation,
              buyerId: user?.uid || "",
              sellerId: user?.uid || "",
              productId: "",
              productTitle: "",
              groupId: conversation.groupId,
              groupName: conversation.participantName,
            };
            writeChatCache(user?.uid, "conversation:" + conversation._id, rich);
            setConversations((current) => [
              rich,
              ...(Array.isArray(current) ? current : []).filter((item) => item._id !== conversation._id),
            ]);
            setNewGroupOpen(false);
            setParams({ conversation: conversation._id }, { replace: true });
          }}
        />
      ) : null}
      {groupInfoOpen && active?.contextType === "group" && active.groupId ? (
        <GroupInfoSheet
          groupId={active.groupId}
          viewerId={user?.uid}
          onClose={() => setGroupInfoOpen(false)}
          onUpdated={(updated) => {
            setConversations((current) => (Array.isArray(current) ? current : []).map((item) => {
              if (item.groupId !== updated._id) return item;
              const next = {
                ...item,
                participantName: updated.name,
                groupName: updated.name,
                profileImage: updated.imageUrl ?? "",
                memberCount: updated.memberCount,
                participants: updated.memberIds,
              };
              writeChatCache(user?.uid, "conversation:" + next._id, next);
              return next;
            }));
          }}
          onLeft={() => {
            setConversations((current) => (Array.isArray(current) ? current : []).filter((item) => item.groupId !== active.groupId));
            setParams({}, { replace: true });
          }}
        />
      ) : null}
      {messagingSheet ? <div className="messages-sheet-backdrop" role="presentation" onClick={() => setMessagingSheet(null)}>
        <section className="messages-bottom-sheet messages-preferences-sheet" role="dialog" aria-modal="true" aria-label={messagingSheet === "away" ? "Away message" : "Messaging settings"} onClick={event => event.stopPropagation()}>
          <div className="messages-sheet-grip" />
          <h2>{messagingSheet === "away" ? "Set away message" : "Messaging settings"}</h2>
          {messagingSheet === "away" ? <>
            <label className="messages-toggle-row"><span><strong>Automatic away reply</strong><small>Send one reply to each conversation during this period.</small></span><input type="checkbox" checked={messagingPreferences.awayMessage.enabled} onChange={event => setMessagingPreferences(current => ({ ...current, awayMessage: { ...current.awayMessage, enabled: event.target.checked } }))} /></label>
            <div className="messages-preferences-grid">
              <label>Start date<input type="datetime-local" value={toDateTimeInput(messagingPreferences.awayMessage.startAt)} onChange={event => setMessagingPreferences(current => ({ ...current, awayMessage: { ...current.awayMessage, startAt: fromDateTimeInput(event.target.value) } }))} /></label>
              <label>End date<input type="datetime-local" value={toDateTimeInput(messagingPreferences.awayMessage.endAt)} onChange={event => setMessagingPreferences(current => ({ ...current, awayMessage: { ...current.awayMessage, endAt: fromDateTimeInput(event.target.value) } }))} /></label>
            </div>
            <label className="messages-away-message">Away message<textarea value={messagingPreferences.awayMessage.message} maxLength={300} onChange={event => setMessagingPreferences(current => ({ ...current, awayMessage: { ...current.awayMessage, message: event.target.value } }))} placeholder="Let people know when you’ll be available." /><small>{messagingPreferences.awayMessage.message.length}/300</small></label>
          </> : <>
            <label className="messages-setting-select">Who can message you?<select value={messagingPreferences.privacy} onChange={event => setMessagingPreferences(current => ({ ...current, privacy: event.target.value as MessagingPreferences["privacy"] }))}><option value="everyone">Everyone</option><option value="nobody">No one (existing conversations remain available)</option></select></label>
            <label className="messages-toggle-row"><span><strong>Read receipts</strong><small>Let others know when you’ve read their messages.</small></span><input type="checkbox" checked={messagingPreferences.readReceipts} onChange={event => setMessagingPreferences(current => ({ ...current, readReceipts: event.target.checked }))} /></label>
            <label className="messages-toggle-row"><span><strong>Online status</strong><small>Show when you’re active and your last seen time.</small></span><input type="checkbox" checked={messagingPreferences.onlineStatus} onChange={event => setMessagingPreferences(current => ({ ...current, onlineStatus: event.target.checked }))} /></label>
            <label className="messages-toggle-row"><span><strong>Message notifications</strong><small>Receive notifications for new messages.</small></span><input type="checkbox" checked={messagingPreferences.notifications} onChange={event => setMessagingPreferences(current => ({ ...current, notifications: event.target.checked }))} /></label>
          </>}
          {messagingPreferencesError ? <p className="messages-preferences-error" role="alert">{messagingPreferencesError}</p> : null}
          {messagingPreferencesNotice ? <p className="messages-preferences-notice" role="status">{messagingPreferencesNotice}</p> : null}
          <div className="messages-sheet-actions"><button type="button" onClick={() => setMessagingSheet(null)}>Cancel</button><button type="button" className="messages-save-button" disabled={!messagingPreferencesLoaded || loadingMessagingPreferences || savingMessagingPreferences} onClick={() => void saveMessagingPreferences()}>{loadingMessagingPreferences ? "Loading…" : savingMessagingPreferences ? "Saving…" : "Save"}</button></div>
        </section>
      </div> : null}
      {imagePreview ? createPortal(<div className={`chat-image-viewer${imagePreviewFullscreen ? " chat-image-viewer-fullscreen" : ""}`} role="dialog" aria-modal="true" aria-label="Photo viewer" onClick={() => { setImagePreview(null); setImagePreviewFullscreen(false); }}><div className="chat-image-viewer-actions" onClick={(event) => event.stopPropagation()}><button type="button" className="chat-image-viewer-back" onClick={() => { setImagePreview(null); setImagePreviewFullscreen(false); }} aria-label="Back to chat"><ArrowBackOutlinedIcon /></button><button type="button" onClick={() => void shareMessageItem(imagePreview.message)} aria-label="Share photo" title="Share"><ShareOutlinedIcon /></button><button type="button" className="chat-image-viewer-delete" onClick={() => { setDeleteTarget(imagePreview.message); setImagePreview(null); setImagePreviewFullscreen(false); }}>Delete</button><button type="button" onClick={() => setImagePreviewFullscreen((open) => !open)} aria-label={imagePreviewFullscreen ? "Exit fullscreen" : "Fullscreen"}><FullscreenOutlinedIcon /></button></div><img src={imagePreview.src} alt={imagePreview.caption || "Shared photo"} onClick={(event) => event.stopPropagation()} />{imagePreview.caption && imagePreview.caption !== "Photo" ? <p><ChatMessageText text={imagePreview.caption} /></p> : null}</div>, document.body) : null}
    </main>
  );
};

const MessagesPage = () => {
  const { user } = useAuthContext();
  return <MessagesPageContent key={user?.uid || "signed-out"} />;
};
export default MessagesPage;
