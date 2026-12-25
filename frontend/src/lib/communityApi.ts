import { axiosClient } from "./axiosClient";
import type { AvatarFrameId } from "../components/UserAvatarFrame";

export type CommunityIdentity = {
  uid: string;
  username: string;
  piUsername: string;
  displayName: string;
  headline?: string;
  country: string;
  bio: string;
  avatar: string;
  coverImage: string;
  role: string;
  sellerActive: boolean;
  openToWork: boolean;
  activeAvatarFrame: AvatarFrameId | null;
  verificationLevel: string;
  verificationStatus: string;
  allowContact: boolean;
  createdAt: string | null;
};
export type CommunityMedia = { type: "image" | "video"; url: string; width?: number; height?: number; altText?: string; taggedPeople?: string[]; captionsVtt?: string };
export type CommunityPoll = {
  question: string;
  options: Array<{ id: string; label: string; votes: number }>;
  expiresAt: string | null;
};
export type CommunityPostType = "post" | "media" | "event" | "celebration" | "job" | "poll" | "document";
export type CommunityReaction = "like" | "love" | "celebrate" | "support" | "insightful";
export type CommunityReactionCounts = Partial<Record<CommunityReaction, number>>;
export type CommunityPost = {
  _id: string;
  authorId: string;
  content: string;
  media: CommunityMedia[];
  type: "post" | "repost";
  repostOf?: string;
  originalPost?: {
    _id: string;
    author: CommunityIdentity;
    authorId?: string;
    content: string;
    media: CommunityMedia[];
    createdAt: string;
    postType?: CommunityPostType;
    audience?: CommunityPost["audience"];
    commentPolicy?: CommunityPost["commentPolicy"];
    brandPartnership?: boolean;
    poll?: CommunityPoll;
    myVote?: string | null;
    event?: CommunityPost["event"];
    celebration?: string;
    job?: CommunityPost["job"];
    document?: CommunityPost["document"];
    reactionCounts?: CommunityReactionCounts;
    likeCount?: number;
    commentCount?: number;
    repostCount?: number;
    likedByMe?: boolean;
    myReaction?: CommunityReaction | null;
    isFollowedByMe?: boolean;
    canComment?: boolean;
  } | null;
  author: CommunityIdentity;
  likedByMe: boolean;
  myReaction?: CommunityReaction | null;
  likeCount: number;
  reactionCounts?: CommunityReactionCounts;
  commentCount: number;
  repostCount: number;
  shareCount?: number;
  savedByMe?: boolean;
  createdAt: string;
  postType?: CommunityPostType;
  audience?: "everyone" | "followers" | "only_me";
  commentPolicy?: "everyone" | "followers" | "nobody";
  collaboratorIds?: string[];
  brandPartnership?: boolean;
  poll?: CommunityPoll;
  myVote?: string | null;
  canComment?: boolean;
  isFollowedByMe?: boolean;
  socialActivity?: { kind: "likes" | "commented" | "reposted" | "follows"; displayName: string } | null;
  event?: { title: string; startsAt: string; location: string };
  celebration?: string;
  job?: { id: string; title: string; company: string; location: string };
  document?: { name: string; url: string };
  publishAt?: string;
  groupId?: string;
};
export type CommunityPostInput = {
  content: string;
  media: CommunityMedia[];
  postType: CommunityPostType;
  audience: NonNullable<CommunityPost["audience"]>;
  commentPolicy: NonNullable<CommunityPost["commentPolicy"]>;
  collaborators: string[];
  brandPartnership: boolean;
  poll?: { question: string; options: string[]; expiresAt?: string };
  event?: { title: string; startsAt: string; location: string };
  celebration?: string;
  jobId?: string;
  document?: { name: string; url: string };
  publishAt?: string;
  groupId?: string;
  clientRequestId?: string;
};
export type CommunityComment = {
  _id: string;
  content: string;
  parentId?: string | null;
  author: { uid: string; displayName: string; avatar: string; activeAvatarFrame?: AvatarFrameId | null };
  createdAt: string;
};
export type PublicProfileResponse = {
  profile: CommunityIdentity;
  stats: { followers: number; following: number; posts: number };
  viewer: { isSelf: boolean; following: boolean };
  isPublic: boolean;
  professional: { headline: string; skills: string[]; company: { name: string; logoUrl: string } | null };
  activities: {
    marketplaceListings: Array<{ id: string; title: string; image: string; pricePi?: number; createdAt?: string }>;
    jobs: number;
    streamVideos: number;
  };
};
export type CommunityConnectionUser = CommunityIdentity & { following: boolean; isSelf: boolean };
export type CommunityConnectionRelation = "followers" | "following";
export type CommunityConnectionsResponse = {
  profile: CommunityIdentity;
  relation: CommunityConnectionRelation;
  users: CommunityConnectionUser[];
  total: number;
  page: number;
  hasMore: boolean;
};

export const getCommunityFeed = async (params: { scope?: "all" | "following"; authorId?: string; groupId?: string; page?: number } = {}) =>
  (await axiosClient.get<{ posts: CommunityPost[]; hasMore: boolean }>("/community/feed", { params })).data;
export const transferGuestCommunitySaves = async () =>
  (await axiosClient.post<{ transferred: number }>("/community/guest/saves/transfer")).data.transferred;
export const getPublicProfile = async (uid: string) =>
  (await axiosClient.get<PublicProfileResponse>(`/community/profiles/${encodeURIComponent(uid)}`)).data;
export const getCommunityConnections = async (uid: string, relation: CommunityConnectionRelation, page = 1) =>
  (await axiosClient.get<CommunityConnectionsResponse>(
    `/community/profiles/${encodeURIComponent(uid)}/${relation}`,
    { params: { page } },
  )).data;
export const getCommunityComments = async (postId: string) =>
  (await axiosClient.get<{ comments: CommunityComment[] }>(`/community/posts/${encodeURIComponent(postId)}/comments`)).data.comments;
export const createCommunityPost = async (input: CommunityPostInput) =>
  {
    const { data } = await axiosClient.post<{ post: CommunityPost }>("/community/posts", input, { timeout: 45_000 });
    const post = data.post;
    if (!post?._id || !Array.isArray(post.media)) throw new Error("The server did not confirm the saved post and its attachments.");
    if (post.media.length !== input.media.length || post.media.some((media, index) => media.url !== input.media[index]?.url)) {
      throw new Error("The post was not confirmed with all uploaded attachments. Your draft is still available to retry.");
    }
    return post;
  };
export const getScheduledCommunityPosts = async () => {
  const { data } = await axiosClient.get<{ posts?: CommunityPost[] }>("/community/posts/scheduled", {
    timeout: 60_000,
    smajSkipResponseCache: true,
  });
  if (!Array.isArray(data.posts)) throw new Error("The scheduled-post response was invalid.");
  return data.posts;
};
export const updateScheduledCommunityPost = async (id: string, input: Partial<CommunityPostInput>) =>
  (await axiosClient.patch<{ post: CommunityPost }>(`/community/posts/${encodeURIComponent(id)}/schedule`, input)).data.post;
export const cancelScheduledCommunityPost = async (id: string) =>
  axiosClient.delete(`/community/posts/${encodeURIComponent(id)}/schedule`);
export const voteOnCommunityPoll = async (postId: string, optionId: string) =>
  (await axiosClient.post<{ myVote: string; options: CommunityPoll["options"] }>(`/community/posts/${encodeURIComponent(postId)}/poll/vote`, { optionId })).data;
export const toggleCommunityLike = async (postId: string) =>
  (await axiosClient.post<{ liked: boolean; likeCount: number }>(`/community/posts/${encodeURIComponent(postId)}/like`)).data;
export const setCommunityReaction = async (postId: string, reaction: CommunityReaction | null) =>
  (await axiosClient.post<{ myReaction: CommunityReaction | null; likeCount: number; reactionCounts: CommunityReactionCounts }>(
    `/community/posts/${encodeURIComponent(postId)}/reaction`, { reaction },
  )).data;
export const createCommunityComment = async (postId: string, content: string, parentId?: string) =>
  (await axiosClient.post<{ comment: CommunityComment }>(`/community/posts/${encodeURIComponent(postId)}/comments`, { content, ...(parentId ? { parentId } : {}) })).data.comment;
export const repostCommunityPost = async (postId: string) =>
  (await axiosClient.post<{ post: CommunityPost }>(`/community/posts/${encodeURIComponent(postId)}/repost`)).data.post;
export const reportCommunityPost = async (postId: string, reason: string) =>
  axiosClient.post(`/community/posts/${encodeURIComponent(postId)}/report`, { reason });
export const reportCommunityComment = async (postId: string, commentId: string, reason: string) =>
  axiosClient.post(`/community/posts/${encodeURIComponent(postId)}/comments/${encodeURIComponent(commentId)}/report`, { reason });
export const deleteCommunityPost = async (postId: string) =>
  axiosClient.delete(`/community/posts/${encodeURIComponent(postId)}`);
export const updateCommunityPost = async (postId: string, content: string) =>
  (await axiosClient.patch<{ post: CommunityPost }>(`/community/posts/${encodeURIComponent(postId)}`, { content })).data.post;
export const setCommunityPostSaved = async (postId: string, saved: boolean) =>
  (await axiosClient.post<{ saved: boolean }>(`/community/posts/${encodeURIComponent(postId)}/save`, { saved })).data.saved;
export const hideCommunityAuthor = async (uid: string) =>
  axiosClient.post(`/community/authors/${encodeURIComponent(uid)}/hide`);
export const markCommunityPostNotInterested = async (postId: string) =>
  axiosClient.post(`/community/posts/${encodeURIComponent(postId)}/not-interested`);
export const recordCommunityPostShare = async (postId: string) =>
  (await axiosClient.post<{ shareCount: number }>(`/community/posts/${encodeURIComponent(postId)}/share`)).data.shareCount;
export type CommunityPersonSearchResult = {
  uid: string;
  username?: string;
  piUsername?: string;
  displayName: string;
  country?: string;
  avatar?: string;
  role?: string;
  sellerActive?: boolean;
  activeAvatarFrame?: AvatarFrameId | null;
  allowContact?: boolean;
  following?: boolean;
  verificationLevel?: string;
  verificationStatus?: string;
};

export const searchCommunityPeople = async (query: string, signal?: AbortSignal) =>
  (await axiosClient.get<{ users: CommunityPersonSearchResult[] }>("/user/search", {
    params: { q: query, limit: 30 },
    signal,
  })).data.users || [];

export const toggleCommunityFollow = async (uid: string) =>
  (await axiosClient.post<{ following: boolean }>(`/community/follow/${encodeURIComponent(uid)}`)).data.following;
export const setCommunityFollow = async (uid: string, following: boolean) =>
  (await axiosClient.post<{ following: boolean }>(`/community/follow/${encodeURIComponent(uid)}`, { following })).data.following;

export type CommunityGroup = {
  _id: string;
  name: string;
  description: string;
  creatorId: string;
  memberIds: string[];
  members: CommunityIdentity[];
  memberCount: number;
  createdAt: string;
  updatedAt: string;
};

export const getCommunityGroups = async () =>
  (await axiosClient.get<{ groups: CommunityGroup[] }>("/community/groups")).data.groups || [];
export const createCommunityGroup = async (input: { name: string; description?: string; memberIds: string[] }) =>
  (await axiosClient.post<{ group: CommunityGroup }>("/community/groups", input)).data.group;
export const updateCommunityGroup = async (groupId: string, input: { name: string; description?: string }) =>
  (await axiosClient.patch<{ group: CommunityGroup }>(`/community/groups/${encodeURIComponent(groupId)}`, input)).data.group;
export const addCommunityGroupMembers = async (groupId: string, memberIds: string[]) =>
  (await axiosClient.post<{ group: CommunityGroup }>(`/community/groups/${encodeURIComponent(groupId)}/members`, { memberIds })).data.group;
export const removeCommunityGroupMember = async (groupId: string, uid: string) =>
  (await axiosClient.delete<{ group: CommunityGroup }>(`/community/groups/${encodeURIComponent(groupId)}/members/${encodeURIComponent(uid)}`)).data.group;
export const deleteCommunityGroup = async (groupId: string) =>
  axiosClient.delete(`/community/groups/${encodeURIComponent(groupId)}`);
export const openCommunityGroupChat = async (groupId: string) =>
  (await axiosClient.post<{ conversation: { _id: string } }>(`/messages/group/${encodeURIComponent(groupId)}`)).data.conversation;
export const getGroupContacts = async (query = "", signal?: AbortSignal) =>
  (await axiosClient.get<{ users: CommunityPersonSearchResult[] }>("/api/users/contacts", {
    params: { ...(query.trim() ? { q: query.trim() } : {}), limit: 30 },
    signal,
  })).data.users || [];

export const createWhatsAppGroup = async (input: {
  name: string;
  description?: string;
  imageDataUrl?: string;
  memberIds: string[];
}) =>
  (await axiosClient.post<{
    group: { _id: string; name: string; description: string; imageUrl?: string; memberIds: string[] };
    conversation: { _id: string; groupId?: string; participantName: string; profileImage?: string; contextType: "group"; memberCount: number; updatedAt: string; lastMessage?: string };
  }>("/api/groups", input)).data;

export type ManagedGroupSettings = {
  onlyAdminsCanSend: boolean;
  onlyAdminsCanEditInfo: boolean;
  onlyAdminsCanAddMembers: boolean;
};

export type ManagedGroupDetails = {
  _id: string;
  name: string;
  description: string;
  imageUrl?: string;
  creatorId: string;
  memberIds: string[];
  memberCount: number;
  myRole: "admin" | "member";
  settings: ManagedGroupSettings;
  conversationId?: string | null;
  createdAt: string;
};

export type ManagedGroupMember = {
  uid: string;
  displayName: string;
  username?: string;
  piUsername?: string;
  avatar?: string;
  role: "admin" | "member";
  isCreator: boolean;
  joinedAt: string;
};

export const getManagedGroup = async (groupId: string) =>
  (await axiosClient.get<{ group: ManagedGroupDetails }>(`/api/groups/${encodeURIComponent(groupId)}`)).data.group;
export const getManagedGroupMembers = async (groupId: string) =>
  (await axiosClient.get<{ members: ManagedGroupMember[]; myRole: "admin" | "member" }>(`/api/groups/${encodeURIComponent(groupId)}/members`)).data;
export const updateManagedGroup = async (
  groupId: string,
  input: { name?: string; description?: string; imageDataUrl?: string; imageUrl?: string; settings?: Partial<ManagedGroupSettings> },
) =>
  (await axiosClient.patch<{ group: ManagedGroupDetails }>(`/api/groups/${encodeURIComponent(groupId)}`, input)).data.group;
export const addManagedGroupMembers = async (groupId: string, memberIds: string[]) =>
  (await axiosClient.post<{ added: string[]; memberIds: string[] }>(`/api/groups/${encodeURIComponent(groupId)}/members`, { memberIds })).data;
export const removeManagedGroupMember = async (groupId: string, userId: string) =>
  (await axiosClient.delete<{ removed: string; memberIds: string[] }>(`/api/groups/${encodeURIComponent(groupId)}/members/${encodeURIComponent(userId)}`)).data;
export const setManagedGroupMemberRole = async (groupId: string, userId: string, role: "admin" | "member") =>
  (await axiosClient.patch<{ userId: string; role: "admin" | "member" }>(`/api/groups/${encodeURIComponent(groupId)}/members/${encodeURIComponent(userId)}`, { role })).data;
export const leaveManagedGroup = async (groupId: string) =>
  (await axiosClient.post<{ left: boolean; groupId: string }>(`/api/groups/${encodeURIComponent(groupId)}/leave`)).data;
