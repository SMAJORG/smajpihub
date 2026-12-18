import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Link, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import AddOutlinedIcon from "@mui/icons-material/AddOutlined";
import ChatOutlinedIcon from "@mui/icons-material/ChatOutlined";
import SearchOutlinedIcon from "@mui/icons-material/SearchOutlined";
import { useAuthContext } from "../../contexts/AuthContext";
import CommunityFeedPostCard from "../../components/CommunityFeedPostCard";
import CommunityGroupsPanel from "../../components/CommunityGroupsPanel";
import CommunityVideoViewer, { type CommunityVideoItem } from "../../components/CommunityVideoViewer";
import TrustBadge from "../../components/TrustBadge";
import UserAvatarFrame from "../../components/UserAvatarFrame";
import { axiosClient } from "../../lib/axiosClient";
import {
  getCommunityFeed,
  searchCommunityPeople,
  transferGuestCommunitySaves,
  type CommunityPersonSearchResult,
  type CommunityPost,
} from "../../lib/communityApi";
import {
  emptyCommunityFeed,
  getCachedCommunityFeed,
  preloadCommunityMedia,
  readCommunityFeedCache,
  writeCommunityFeedCache,
  type CommunityFeedScope,
  type CommunityFeedSnapshot,
} from "../../lib/communityFeedCache";
import { setCommunityVideoViewerOpen } from "../../components/communityVideoPlayback";
import { showFeedback } from "../../lib/feedback";
import "./community.css";

type FeedScope = CommunityFeedScope;
type FeedSnapshot = CommunityFeedSnapshot;
type FeedSnapshots = Record<FeedScope, FeedSnapshot>;

const CommunityPage = () => {
  const { user } = useAuthContext();
  const location = useLocation();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const incomingPublishedPost = (location.state as { communityPublishedPost?: CommunityPost } | null)?.communityPublishedPost;
  const [scope, setScope] = useState<FeedScope>("all");
  const [sectionTab, setSectionTab] = useState<"feed" | "groups">(() => (params.get("tab") === "groups" ? "groups" : "feed"));
  useEffect(() => {
    if (params.get("tab") === "groups" && user?.uid) setSectionTab("groups");
  }, [params, user?.uid]);
  const [searchText, setSearchText] = useState("");
  const [peopleResults, setPeopleResults] = useState<CommunityPersonSearchResult[]>([]);
  const [peopleLoading, setPeopleLoading] = useState(false);
  const [peopleError, setPeopleError] = useState("");
  const [peopleSearchedQuery, setPeopleSearchedQuery] = useState("");
  const [searchOpen, setSearchOpen] = useState(false);
  const [recent, setRecent] = useState<string[]>([]);
  const [removeRecent, setRemoveRecent] = useState<string | null>(null);
  const historyKey = "smaj-community-search:" + (user?.uid || "guest");
  const holdTimer = useRef<number | undefined>(undefined);
  const held = useRef(false);
  const searchInput = useRef<HTMLInputElement>(null);
  useEffect(() => {
    try { const value = JSON.parse(localStorage.getItem(historyKey) || "[]"); setRecent(Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : []); } catch { setRecent([]); }
  }, [historyKey]);
  const updateRecent = (next: string[]) => {
    setRecent(next);
    try { localStorage.setItem(historyKey, JSON.stringify(next)); } catch { /* storage unavailable */ }
  };
  const saveSearch = (value: string) => {
    const term = value.trim();
    if (term) updateRecent([term, ...recent.filter(item => item.toLowerCase() !== term.toLowerCase())].slice(0, 30));
  };
  const closeSearch = () => { setSearchOpen(false); setSearchText(""); setRemoveRecent(null); };
  useEffect(() => {
    if (!searchOpen) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape") { setSearchOpen(false); setSearchText(""); setRemoveRecent(null); } };
    window.addEventListener("keydown", escape);
    return () => { document.body.style.overflow = previous; window.removeEventListener("keydown", escape); window.clearTimeout(holdTimer.current); };
  }, [searchOpen]);
  const [feeds, setFeeds] = useState<FeedSnapshots>(() => ({
    all: readCommunityFeedCache(user?.uid, "all")?.snapshot || (incomingPublishedPost
      ? { posts: [incomingPublishedPost], hasMore: false, page: 1, loaded: true }
      : emptyCommunityFeed()),
    following: readCommunityFeedCache(user?.uid, "following")?.snapshot || emptyCommunityFeed(),
  }));
  const feedsRef = useRef(feeds);
  const [feedOwner, setFeedOwner] = useState(user?.uid);
  const activeFeed = feedOwner === user?.uid ? feeds[scope] : emptyCommunityFeed();
  const posts = activeFeed.posts;
  const hasMore = activeFeed.hasMore;
  const page = activeFeed.page;
  const [loading, setLoading] = useState(!activeFeed.loaded);
  const activeScopeRef = useRef(scope);
  activeScopeRef.current = scope;
  const [unreadMessageCount, setUnreadMessageCount] = useState(0);
  const [feedError, setFeedError] = useState<{ scope: FeedScope; message: string } | null>(null);
  const error = feedError?.scope === scope ? feedError.message : "";
  const [videoViewerIndex, setVideoViewerIndex] = useState<number | null>(null);
  const feedScrollPosition = useRef<{ element: HTMLElement | null; top: number; windowTop: number } | null>(null);
  const scrollRestore = useRef<{ element: HTMLElement; isRoot: boolean; top: number; pending: boolean } | null>(null);
  const pendingPublishedPost = useRef(incomingPublishedPost || null);

  const updateFeed = useCallback((targetScope: FeedScope, update: (snapshot: FeedSnapshot) => FeedSnapshot) => {
    const nextFeed = update(feedsRef.current[targetScope]);
    const nextFeeds = { ...feedsRef.current, [targetScope]: nextFeed };
    feedsRef.current = nextFeeds;
    setFeeds(nextFeeds);
    writeCommunityFeedCache(user?.uid, targetScope, nextFeed);
  }, [user?.uid]);

  useEffect(() => {
    if (feedOwner === user?.uid) return;
    const all = readCommunityFeedCache(user?.uid, "all")?.snapshot || (pendingPublishedPost.current
      ? { posts: [pendingPublishedPost.current], hasMore: false, page: 1, loaded: true }
      : emptyCommunityFeed());
    const following = readCommunityFeedCache(user?.uid, "following")?.snapshot || emptyCommunityFeed();
    const nextFeeds = { all, following };
    feedsRef.current = nextFeeds;
    setFeeds(nextFeeds);
    setFeedOwner(user?.uid);
  }, [feedOwner, user?.uid]);

  useEffect(() => {
    setLoading(!activeFeed.loaded);
  }, [scope, feedOwner, activeFeed.loaded]);

  const load = useCallback(async (nextPage = 1, keep = false, forceRefresh = false) => {
    const existing = feedsRef.current[scope];
    if (!existing.loaded && !existing.posts.length) setLoading(true);
    setFeedError(null);
    try {
      if (user?.uid && nextPage === 1) {
        try {
          await transferGuestCommunitySaves();
        } catch (reason) {
          console.error("Could not transfer guest community saves", reason);
        }
      }
      const result = nextPage === 1
        ? await getCachedCommunityFeed(user?.uid, scope, forceRefresh)
        : { ...await getCommunityFeed({ scope, page: nextPage }), page: nextPage, loaded: true };
      const feedPosts = result.posts;
      const pending = pendingPublishedPost.current;
      if (scope === "all" && pending && !feedPosts.some(post => post._id === pending._id)) feedPosts.unshift(pending);
      if (pending && feedPosts.some(post => post._id === pending._id)) pendingPublishedPost.current = null;
      updateFeed(scope, current => ({
        posts: keep ? [...current.posts, ...feedPosts.filter(post => !current.posts.some(item => item._id === post._id))] : feedPosts,
        hasMore: result.hasMore,
        page: nextPage,
        loaded: true,
      }));
    } catch (reason) {
      if (!existing.loaded && !existing.posts.length) {
        const message = reason && typeof reason === "object" && "response" in reason
          && (reason as { response?: { status?: number } }).response?.status === 401
          ? "Public community posts could not be loaded."
          : "Community posts could not be loaded. Please try again.";
        setFeedError({ scope, message });
        showFeedback(message, "error");
      }
    } finally {
      if (activeScopeRef.current === scope) setLoading(false);
    }
  }, [scope, updateFeed, user?.uid]);
  const refreshFeed = useCallback(() => { void load(1, false, true); }, [load]);
  const dismissPost = useCallback((postId: string) => {
    updateFeed(scope, current => ({ ...current, posts: current.posts.filter(post => post._id !== postId) }));
  }, [scope, updateFeed]);

  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    const userId = user?.uid;
    const feed = document.querySelector<HTMLElement>(".community-private-shell .community-feed");
    const rootScroller = document.scrollingElement as HTMLElement | null;
    if (!userId || !feed || !rootScroller) return;
    let scroller = rootScroller;
    for (let element = feed.parentElement; element; element = element.parentElement) {
      const overflowY = window.getComputedStyle(element).overflowY;
      if ((overflowY === "auto" || overflowY === "scroll")
        && (element.matches(".private-content") || element.scrollHeight > element.clientHeight + 2)) {
        scroller = element;
        break;
      }
    }
    const isRoot = scroller === rootScroller;
    const key = `smaj-community-scroll-v1:${userId}`;
    let savedTop = 0;
    try {
      const saved = JSON.parse(window.sessionStorage.getItem(key) || "null") as { top?: number; isRoot?: boolean } | null;
      if (saved && saved.isRoot === isRoot && Number.isFinite(saved.top)) savedTop = Math.max(0, Number(saved.top));
    } catch {
      window.sessionStorage.removeItem(key);
    }
    scrollRestore.current = { element: scroller, isRoot, top: savedTop, pending: savedTop > 0 };
    const persistPosition = () => {
      const top = isRoot ? window.scrollY || rootScroller.scrollTop : scroller.scrollTop;
      try {
        window.sessionStorage.setItem(key, JSON.stringify({ top, isRoot }));
      } catch {
        // The feed remains usable when session storage is unavailable.
      }
    };
    const target: Window | HTMLElement = isRoot ? window : scroller;
    target.addEventListener("scroll", persistPosition, { passive: true });
    return () => {
      persistPosition();
      target.removeEventListener("scroll", persistPosition);
      scrollRestore.current = null;
    };
  }, [user?.uid]);
  useEffect(() => {
    const position = scrollRestore.current;
    if (!activeFeed.loaded || !position?.pending) return;
    const frame = window.requestAnimationFrame(() => {
      if (!position.element.isConnected) return;
      if (position.isRoot) window.scrollTo({ top: position.top });
      else position.element.scrollTop = position.top;
      position.pending = false;
    });
    return () => window.cancelAnimationFrame(frame);
  }, [activeFeed.loaded, feedOwner, scope]);
  useEffect(() => { preloadCommunityMedia(posts); }, [posts]);
  useEffect(() => () => setCommunityVideoViewerOpen(false), []);
  useEffect(() => {
    const post = pendingPublishedPost.current;
    if (!post) return;
    updateFeed("all", current => ({
      ...current,
      posts: [post, ...current.posts.filter(item => item._id !== post._id)],
      loaded: true,
    }));
    showFeedback("Post published successfully.", "success");
    navigate(`${location.pathname}${location.search}`, { replace: true, state: null });
  }, [location.pathname, location.search, navigate, updateFeed]);
  useEffect(() => {
    const target = params.get("post");
    if (!target || loading) return;
    document.getElementById(`community-post-${target}`)?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [loading, params, posts]);

  useEffect(() => {
    const userId = user?.uid;
    if (!userId) return;
    let active = true;
    let cursor = "";
    let generation = 0;
    let request: AbortController | null = null;
    let retryTimer: number | null = null;
    const updateCount = (conversations: Array<{ _id: string; unreadBy?: string[]; unreadCount?: number }>) => {
      const unread = new Map(conversations.map(conversation => [conversation._id, conversation]));
      const count = [...unread.values()]
        .filter(conversation => conversation.unreadBy?.includes(userId))
        .reduce((total, conversation) => total + Math.max(1, conversation.unreadCount || 0), 0);
      setUnreadMessageCount(count);
    };
    const synchronize = async (run = generation) => {
      if (!active || run !== generation || document.hidden || !navigator.onLine) return;
      const controller = new AbortController();
      request = controller;
      try {
        const { data } = await axiosClient.get<{ cursor: string; conversations: Array<{ _id: string; unreadBy?: string[]; unreadCount?: number }> }>("/messages/sync", {
          params: { cursor, context: "all" },
          timeout: 30000,
          signal: controller.signal,
          headers: { "X-SMAJ-Chat-Owner": userId, "X-SMAJ-Silent": "true" },
        });
        if (!active || run !== generation) return;
        cursor = data.cursor;
        updateCount(data.conversations);
        retryTimer = window.setTimeout(() => void synchronize(run), 0);
      } catch {
        if (active && run === generation && !controller.signal.aborted) {
          retryTimer = window.setTimeout(() => void synchronize(run), 3000);
        }
      }
    };
    const reconnect = () => {
      generation++;
      cursor = "";
      request?.abort();
      if (retryTimer !== null) window.clearTimeout(retryTimer);
      if (!document.hidden && navigator.onLine) void synchronize();
    };
    void synchronize();
    window.addEventListener("focus", reconnect);
    window.addEventListener("online", reconnect);
    document.addEventListener("visibilitychange", reconnect);
    return () => {
      active = false;
      request?.abort();
      if (retryTimer !== null) window.clearTimeout(retryTimer);
      window.removeEventListener("focus", reconnect);
      window.removeEventListener("online", reconnect);
      document.removeEventListener("visibilitychange", reconnect);
    };
  }, [user?.uid]);

  const trimmedSearch = searchText.trim();
  const normalizedSearchQuery = trimmedSearch.replace(/^@+/, "").trim();

  useEffect(() => {
    if (!normalizedSearchQuery) {
      setPeopleResults([]);
      setPeopleLoading(false);
      setPeopleError("");
      setPeopleSearchedQuery("");
      return;
    }
    const controller = new AbortController();
    setPeopleLoading(true);
    setPeopleError("");
    const timer = window.setTimeout(() => {
      void searchCommunityPeople(normalizedSearchQuery, controller.signal)
        .then(users => {
          if (controller.signal.aborted) return;
          setPeopleResults(users);
          setPeopleSearchedQuery(normalizedSearchQuery);
        })
        .catch(() => {
          if (controller.signal.aborted) return;
          setPeopleResults([]);
          setPeopleSearchedQuery(normalizedSearchQuery);
          setPeopleError("People search could not be loaded. Please try again.");
        })
        .finally(() => {
          if (!controller.signal.aborted) setPeopleLoading(false);
        });
    }, 200);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [normalizedSearchQuery]);

  const filteredPosts = posts;
  const videoItems = useMemo<CommunityVideoItem[]>(() => filteredPosts.flatMap(post => {
    const target = post.originalPost ? { ...post, ...post.originalPost } as CommunityPost : post;
    return target.media.filter(media => media.type === "video").map(media => ({
      post: target,
      media,
      author: target.author,
      content: target.content,
    }));
  }), [filteredPosts]);
  const openVideo = useCallback((post: CommunityPost, media: { url: string }) => {
    const index = videoItems.findIndex(item => item.post._id === post._id && item.media.url === media.url);
    if (index < 0) return;
    const rootScroller = document.scrollingElement as HTMLElement | null;
    const feed = document.querySelector<HTMLElement>(".community-private-shell .community-feed");
    let element: HTMLElement | null = null;
    for (let candidate = feed?.parentElement || null; candidate; candidate = candidate.parentElement) {
      const overflowY = window.getComputedStyle(candidate).overflowY;
      if ((overflowY === "auto" || overflowY === "scroll") && candidate.scrollHeight > candidate.clientHeight + 2) {
        element = candidate;
        break;
      }
    }
    element ||= rootScroller;
    feedScrollPosition.current = { element, top: element?.scrollTop || 0, windowTop: window.scrollY };
    setCommunityVideoViewerOpen(true);
    setVideoViewerIndex(index);
  }, [videoItems]);
  const closeVideo = useCallback(() => {
    setCommunityVideoViewerOpen(false);
    setVideoViewerIndex(null);
    requestAnimationFrame(() => {
      const position = feedScrollPosition.current;
      if (!position) return;
      if (position.element === document.scrollingElement) window.scrollTo({ top: position.windowTop });
      else if (position.element) position.element.scrollTop = position.top;
    });
  }, []);

  return (
    <main className="private-page community-page">
      <div className="community-feed-chrome">
        <header className="community-feed-header">
          <Link
            className="community-feed-avatar"
            to={user?.uid ? `/people/${encodeURIComponent(user.uid)}` : "/home"}
            aria-label={user?.uid ? "View your profile" : "SMAJ PI HUB home"}
          >
            <UserAvatarFrame name={user?.displayName || user?.username || "Pi user"} image={user?.avatar} frame={user?.activeAvatarFrame} size={42} />
          </Link>
          <button type="button" className="community-search community-search-launch" onClick={() => { setSearchText(""); setSearchOpen(true); }} aria-label="Open community search">
            <SearchOutlinedIcon aria-hidden="true" /><span>Search community</span>
          </button>
          {user?.uid ? <button
            className="community-header-action"
            type="button"
            aria-label="Create a post"
            onClick={() => navigate("/community/create")}
          >
            <AddOutlinedIcon />
          </button> : null}
          {user?.uid ? <Link
            className="community-header-action community-messages-action notification-icon"
            to="/messages"
            aria-label={unreadMessageCount ? `Messages, ${unreadMessageCount > 99 ? "99+" : unreadMessageCount} unread messages` : "Messages"}
            title="Messages"
          >
            <ChatOutlinedIcon />
            {unreadMessageCount ? <span className="community-message-badge">{unreadMessageCount > 99 ? "99+" : unreadMessageCount}</span> : null}
          </Link> : null}
        </header>
        <nav className="community-feed-tabs" aria-label="Community feed">
          <button type="button" className={sectionTab === "feed" && scope === "all" ? "active" : ""} onClick={() => { setSectionTab("feed"); setScope("all"); }}>For you</button>
          <button type="button" className={sectionTab === "feed" && scope === "following" ? "active" : ""} disabled={!user?.uid} onClick={() => { setSectionTab("feed"); setScope("following"); }}>Following</button>
          <button type="button" className={sectionTab === "groups" ? "active" : ""} disabled={!user?.uid} onClick={() => setSectionTab("groups")}>Groups</button>
        </nav>
      </div>
      {sectionTab === "groups" && user?.uid ? <CommunityGroupsPanel viewerId={user.uid} /> : <>
      <section className="community-feed" aria-label="Community posts" aria-busy={loading}>
        {!activeFeed.loaded && !filteredPosts.length && !error ? <p className="community-feed-loading" role="status">Loading community posts…</p> : null}
        {!error && !filteredPosts.length && activeFeed.loaded ? (
          <div className="private-state compact">
            <h2>{scope === "following" ? "No posts from people you follow" : "No community posts yet"}</h2>
            <p>{scope === "following" ? "Follow people from Search or their public profiles to see their posts here." : "Be the first to share something with the community."}</p>
            {scope === "following" ? <Link to="/search">Search people</Link> : null}
          </div>
        ) : null}
        {filteredPosts.map(post => <CommunityFeedPostCard
          key={post._id}
          post={post}
          viewerId={user?.uid}
          viewerAvatarFrame={user?.activeAvatarFrame}
          onChange={refreshFeed}
          onDismiss={dismissPost}
          onOpenVideo={openVideo}
        />)}
      </section>
      {hasMore ? <button className="community-load-more" type="button" disabled={loading} onClick={() => void load(page + 1, true)}>{loading ? "Loading…" : "Load more"}</button> : null}
      {!loading && error ? <button className="community-load-more" type="button" onClick={() => void load()}>Retry</button> : null}
      </>}
      {videoViewerIndex !== null ? <CommunityVideoViewer
        items={videoItems}
        index={videoViewerIndex}
        viewerId={user?.uid}
        onClose={closeVideo}
        onChange={refreshFeed}
      /> : null}
      {searchOpen ? createPortal(
        <section className="community-dedicated-search" role="dialog" aria-modal="true" aria-label="Community search">
          <form className="community-dedicated-search-header" onSubmit={event => { event.preventDefault(); saveSearch(searchText); searchInput.current?.blur(); }}>
            <label className="community-search">
              <SearchOutlinedIcon aria-hidden="true" />
              <input ref={searchInput} autoFocus type="text" inputMode="search" enterKeyHint="search" aria-label="Search people" placeholder="Search community" value={searchText} onChange={event => setSearchText(event.target.value)} />
              {searchText ? <button type="button" aria-label="Clear search" onClick={() => { setSearchText(""); searchInput.current?.focus(); }}>×</button> : null}
            </label>
            <button type="button" onClick={closeSearch}>Cancel</button>
          </form>
          <div className="community-dedicated-search-body">
            {!trimmedSearch ? <>
              <div className="community-dedicated-recent-head"><h2>Recent</h2>{recent.length ? <button type="button" aria-label="Clear recent searches" onClick={() => setRemoveRecent("")}>×</button> : null}</div>
              {recent.map(term => <button key={term} type="button" className="community-dedicated-recent" onPointerDown={() => { held.current = false; holdTimer.current = window.setTimeout(() => { held.current = true; setRemoveRecent(term); }, 550); }} onPointerUp={() => window.clearTimeout(holdTimer.current)} onPointerCancel={() => window.clearTimeout(holdTimer.current)} onPointerLeave={() => window.clearTimeout(holdTimer.current)} onContextMenu={event => { event.preventDefault(); window.clearTimeout(holdTimer.current); held.current = true; setRemoveRecent(term); }} onClick={() => { if (held.current) { held.current = false; return; } setSearchText(term); saveSearch(term); }}><span>{term}</span><span aria-hidden="true">↖</span></button>)}
              {!recent.length ? <p className="community-people-status">No recent searches</p> : null}
            </> : <>
              {peopleLoading || peopleSearchedQuery !== normalizedSearchQuery ? <p className="community-people-status" role="status">Searching…</p> : peopleError ? <p className="community-people-status" role="alert">{peopleError}</p> : peopleResults.length ? peopleResults.map(person => <div key={person.uid} className="community-dedicated-result"><Link className="community-dedicated-person community-people-identity" to={`/people/${encodeURIComponent(person.uid)}`} onClick={() => { saveSearch(searchText); closeSearch(); }}>
                <UserAvatarFrame name={person.displayName} image={person.avatar} frame={person.uid === user?.uid ? user?.activeAvatarFrame : person.activeAvatarFrame} size={44} />
                <div className="community-people-meta"><strong><span title={person.displayName}>{person.displayName}</span><TrustBadge userId={person.uid} /></strong><small>@{person.piUsername || person.username || person.uid}</small></div>
              </Link>{person.uid !== user?.uid ? <Link className="community-dedicated-message" aria-label={`Message ${person.displayName}`} to={`/messages?${new URLSearchParams({ recipient: person.uid, name: person.displayName, avatar: person.avatar || "" })}`} onClick={() => { saveSearch(searchText); closeSearch(); }}><ChatOutlinedIcon /></Link> : null}</div>) : <p className="community-people-status">No matching people</p>}
            </>}
          </div>
          {removeRecent !== null ? <div className="community-dedicated-sheet-backdrop" onClick={() => setRemoveRecent(null)}><div className="community-dedicated-sheet" role="dialog" aria-label="Remove recent search" onClick={event => event.stopPropagation()}><strong>{removeRecent || "Clear all recent searches?"}</strong><button type="button" onClick={() => { updateRecent(removeRecent ? recent.filter(term => term !== removeRecent) : []); setRemoveRecent(null); }}>{removeRecent ? "Remove from recent searches" : "Clear all"}</button><button type="button" onClick={() => setRemoveRecent(null)}>Cancel</button></div></div> : null}
        </section>, document.body
      ) : null}
    </main>
  );
};

export default CommunityPage;
