export type GroupRole = "admin" | "member";
export type GroupMemberStatus = "active" | "left" | "removed";

export type GroupSettings = {
  onlyAdminsCanSend: boolean;
  onlyAdminsCanEditInfo: boolean;
  onlyAdminsCanAddMembers: boolean;
};

export const DEFAULT_GROUP_SETTINGS: GroupSettings = {
  onlyAdminsCanSend: false,
  onlyAdminsCanEditInfo: true,
  onlyAdminsCanAddMembers: false,
};

export type GroupDocument = {
  name: string;
  description: string;
  imageUrl?: string;
  creatorId: string;
  memberIds: string[];
  settings: GroupSettings;
  status: "active" | "deleted";
  createdAt: Date;
  updatedAt: Date;
};

export type GroupMemberDocument = {
  groupId: string;
  userId: string;
  role: GroupRole;
  status: GroupMemberStatus;
  addedBy: string;
  joinedAt: Date;
  updatedAt: Date;
};

export type GroupInvitationDocument = {
  groupId: string;
  tokenHash: string;
  createdBy: string;
  maxUses?: number | null;
  usedCount: number;
  expiresAt?: Date | null;
  revokedAt?: Date | null;
  revokedBy?: string | null;
  createdAt: Date;
};

export type GroupAuditAction =
  | "group_created"
  | "group_updated"
  | "member_added"
  | "member_removed"
  | "member_left"
  | "role_changed"
  | "settings_updated"
  | "invite_created"
  | "invite_revoked"
  | "invite_joined"
  | "group_deleted";

export type GroupAuditLogDocument = {
  groupId: string;
  actorId: string;
  action: GroupAuditAction;
  targetId?: string;
  meta?: Record<string, unknown>;
  createdAt: Date;
};
