import { useCallback, useEffect, useRef, useState, type ChangeEvent, type FormEvent } from "react";
import { createPortal } from "react-dom";
import ArrowBackOutlinedIcon from "@mui/icons-material/ArrowBackOutlined";
import GroupsOutlinedIcon from "@mui/icons-material/GroupsOutlined";
import PersonAddOutlinedIcon from "@mui/icons-material/PersonAddOutlined";
import PhotoCameraOutlinedIcon from "@mui/icons-material/PhotoCameraOutlined";
import SearchOutlinedIcon from "@mui/icons-material/SearchOutlined";
import UserAvatarFrame from "./UserAvatarFrame";
import {
  addManagedGroupMembers,
  getGroupContacts,
  getManagedGroup,
  getManagedGroupMembers,
  leaveManagedGroup,
  removeManagedGroupMember,
  setManagedGroupMemberRole,
  updateManagedGroup,
  type CommunityPersonSearchResult,
  type ManagedGroupDetails,
  type ManagedGroupMember,
} from "../lib/communityApi";

const MAX_GROUP_IMAGE_BYTES = 5 * 1024 * 1024;
const ALLOWED_IMAGE_TYPES = new Set(["image/png", "image/jpeg", "image/webp"]);

type Props = {
  groupId: string;
  viewerId?: string;
  onClose: () => void;
  onLeft?: () => void;
  onUpdated?: (group: ManagedGroupDetails) => void;
};

const GroupInfoSheet = ({ groupId, viewerId, onClose, onLeft, onUpdated }: Props) => {
  const [group, setGroup] = useState<ManagedGroupDetails | null>(null);
  const [members, setMembers] = useState<ManagedGroupMember[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [statusMessage, setStatusMessage] = useState("");
  const [editName, setEditName] = useState("");
  const [editDescription, setEditDescription] = useState("");
  const [pendingImageDataUrl, setPendingImageDataUrl] = useState<string | null>(null);
  const [removeImage, setRemoveImage] = useState(false);
  const [saving, setSaving] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [contactQuery, setContactQuery] = useState("");
  const [contacts, setContacts] = useState<CommunityPersonSearchResult[]>([]);
  const [loadingContacts, setLoadingContacts] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [g, m] = await Promise.all([getManagedGroup(groupId), getManagedGroupMembers(groupId)]);
      setGroup(g);
      setMembers(m.members || []);
      setEditName(g.name);
      setEditDescription(g.description || "");
      setPendingImageDataUrl(null);
      setRemoveImage(false);
    } catch (failure: any) {
      setError(failure?.response?.data?.message || "Could not load group details.");
    } finally {
      setLoading(false);
    }
  }, [groupId]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  useEffect(() => {
    if (!addOpen) return;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setLoadingContacts(true);
      try {
        const list = await getGroupContacts(contactQuery, controller.signal);
        const existing = new Set(members.map((m) => m.uid));
        setContacts(list.filter((person) => !existing.has(person.uid)));
      } catch {
        if (!controller.signal.aborted) setContacts([]);
      } finally {
        if (!controller.signal.aborted) setLoadingContacts(false);
      }
    }, 200);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [addOpen, contactQuery, members]);

  const creatorName = members.find((m) => m.isCreator)?.displayName || "";
  const isAdmin = group?.myRole === "admin";
  const canEditInfo = Boolean(group && (!group.settings.onlyAdminsCanEditInfo || isAdmin));
  const canAddMembers = Boolean(group && (!group.settings.onlyAdminsCanAddMembers || isAdmin));
  const displayedImage = removeImage ? "" : (pendingImageDataUrl || group?.imageUrl || "");

  const handlePhotoSelect = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.currentTarget.value = "";
    if (!file) return;
    if (!ALLOWED_IMAGE_TYPES.has(file.type)) {
      setError("Group photo must be a PNG, JPG, or WebP image.");
      return;
    }
    if (file.size > MAX_GROUP_IMAGE_BYTES) {
      setError("Group photo must be 5 MB or smaller.");
      return;
    }
    setError("");
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") {
        setPendingImageDataUrl(reader.result);
        setRemoveImage(false);
      }
    };
    reader.onerror = () => setError("Could not read the selected image file.");
    reader.readAsDataURL(file);
  };

  const handleSaveInfo = async (event: FormEvent) => {
    event.preventDefault();
    if (!group || saving) return;
    setSaving(true);
    setStatusMessage("");
    setError("");
    try {
      const updated = await updateManagedGroup(groupId, {
        name: editName.trim(),
        description: editDescription.trim(),
        ...(pendingImageDataUrl ? { imageDataUrl: pendingImageDataUrl } : removeImage ? { imageUrl: "" } : {}),
      });
      setGroup(updated);
      setPendingImageDataUrl(null);
      setRemoveImage(false);
      onUpdated?.(updated);
      setStatusMessage("Group info updated.");
    } catch (failure: any) {
      setError(failure?.response?.data?.message || "Could not update group info.");
    } finally {
      setSaving(false);
    }
  };

  const handleToggleSetting = async (key: keyof ManagedGroupDetails["settings"]) => {
    if (!group || !isAdmin || saving) return;
    setSaving(true);
    setError("");
    try {
      const updated = await updateManagedGroup(groupId, { settings: { [key]: !group.settings[key] } });
      setGroup(updated);
      onUpdated?.(updated);
      setStatusMessage("Group permissions updated.");
    } catch (failure: any) {
      setError(failure?.response?.data?.message || "Could not update group permissions.");
    } finally {
      setSaving(false);
    }
  };

  const handleAddMember = async (person: CommunityPersonSearchResult) => {
    if (!group || !canAddMembers || saving) return;
    setSaving(true);
    setError("");
    setStatusMessage("");
    try {
      const result = await addManagedGroupMembers(groupId, [person.uid]);
      const refreshed = await getManagedGroupMembers(groupId);
      setMembers(refreshed.members || []);
      const nextGroup: ManagedGroupDetails = {
        ...group,
        memberIds: result.memberIds,
        memberCount: result.memberIds.length,
      };
      setGroup(nextGroup);
      onUpdated?.(nextGroup);
      setStatusMessage(`Added ${person.displayName} to the group.`);
    } catch (failure: any) {
      setError(failure?.response?.data?.message || "Could not add participant.");
    } finally {
      setSaving(false);
    }
  };

  const handleRoleToggle = async (member: ManagedGroupMember) => {
    if (!isAdmin || member.isCreator || saving) return;
    setSaving(true);
    setError("");
    try {
      const nextRole = member.role === "admin" ? "member" : "admin";
      await setManagedGroupMemberRole(groupId, member.uid, nextRole);
      setMembers((current) => current.map((m) => (m.uid === member.uid ? { ...m, role: nextRole } : m)));
      setStatusMessage(`${member.displayName} is now ${nextRole === "admin" ? "an admin" : "a member"}.`);
    } catch (failure: any) {
      setError(failure?.response?.data?.message || "Could not change member role.");
    } finally {
      setSaving(false);
    }
  };

  const handleRemove = async (member: ManagedGroupMember) => {
    if (!group || !isAdmin || member.isCreator || saving) return;
    setSaving(true);
    setError("");
    try {
      const result = await removeManagedGroupMember(groupId, member.uid);
      setMembers((current) => current.filter((m) => m.uid !== member.uid));
      const nextGroup: ManagedGroupDetails = {
        ...group,
        memberIds: result.memberIds,
        memberCount: result.memberIds.length,
      };
      setGroup(nextGroup);
      onUpdated?.(nextGroup);
      setStatusMessage(`Removed ${member.displayName}.`);
    } catch (failure: any) {
      setError(failure?.response?.data?.message || "Could not remove member.");
    } finally {
      setSaving(false);
    }
  };

  const handleLeave = async () => {
    if (saving) return;
    setSaving(true);
    setError("");
    try {
      await leaveManagedGroup(groupId);
      onLeft?.();
      onClose();
    } catch (failure: any) {
      setError(failure?.response?.data?.message || "Could not leave group.");
    } finally {
      setSaving(false);
    }
  };

  return createPortal(
    <div className="messages-sheet-backdrop messages-group-sheet-backdrop" role="presentation" onClick={onClose}>
      <section className="messages-bottom-sheet messages-new-group-shell messages-group-info-shell" role="dialog" aria-modal="true" aria-label="Group info" onClick={(e) => e.stopPropagation()}>
        <div className="messages-sheet-grip" />
        <header className="messages-new-group-header">
          <button type="button" aria-label="Close group info" onClick={onClose}>
            <ArrowBackOutlinedIcon />
          </button>
          <div>
            <h2>Group info</h2>
            <small>{group ? `${members.length} member${members.length === 1 ? "" : "s"}` : "Loading…"}</small>
          </div>
        </header>

        {loading ? (
          <p className="new-group-state" role="status">Loading group details…</p>
        ) : group ? (
          <div className="new-group-step messages-group-info-body">
            <div className="new-group-review-card">
              <span className="new-group-review-avatar">
                {displayedImage ? <img src={displayedImage} alt={group.name} /> : <GroupsOutlinedIcon />}
              </span>
              <div className="new-group-review-info">
                <strong>{group.name}</strong>
                <p>{group.description || "No description added."}</p>
                <span className="new-group-review-count">
                  {creatorName ? `Created by ${creatorName} · ` : "Created "}{new Date(group.createdAt).toLocaleDateString()}
                </span>
              </div>
            </div>

            {canEditInfo ? (
              <form className="new-group-step" onSubmit={handleSaveInfo}>
                <div className="new-group-avatar-picker">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    hidden
                    onChange={handlePhotoSelect}
                  />
                  <button
                    type="button"
                    className="new-group-avatar-trigger"
                    aria-label="Change group photo"
                    onClick={() => fileInputRef.current?.click()}
                  >
                    {displayedImage ? <img src={displayedImage} alt="Group photo preview" /> : <PhotoCameraOutlinedIcon />}
                  </button>
                  <div className="new-group-avatar-copy">
                    <strong>Group photo</strong>
                    <small>PNG, JPG, or WebP · Max 5 MB</small>
                    <div className="new-group-row-actions">
                      <button type="button" className="new-group-link-btn" onClick={() => fileInputRef.current?.click()}>
                        {displayedImage ? "Change photo" : "Upload photo"}
                      </button>
                      {displayedImage ? (
                        <button type="button" className="new-group-link-btn" onClick={() => { setPendingImageDataUrl(null); setRemoveImage(true); }}>
                          Remove
                        </button>
                      ) : null}
                    </div>
                  </div>
                </div>
                <label className="new-group-field">
                  <span><strong>Group name</strong><small>{editName.length}/60</small></span>
                  <input value={editName} onChange={(e) => setEditName(e.target.value)} minLength={2} maxLength={60} required />
                </label>
                <label className="new-group-field">
                  <span><strong>Description</strong><small>{editDescription.length}/240</small></span>
                  <textarea value={editDescription} onChange={(e) => setEditDescription(e.target.value)} maxLength={240} rows={2} />
                </label>
                <button type="submit" className="new-group-btn-primary" disabled={saving || editName.trim().length < 2}>
                  {saving ? "Saving…" : "Save changes"}
                </button>
              </form>
            ) : null}

            {isAdmin ? (
              <div className="new-group-review-members">
                <div className="new-group-review-members-head"><strong>Group permissions</strong></div>
                <label className="messages-toggle-row">
                  <span><strong>Only admins can send messages</strong></span>
                  <input type="checkbox" checked={group.settings.onlyAdminsCanSend} disabled={saving} onChange={() => void handleToggleSetting("onlyAdminsCanSend")} />
                </label>
                <label className="messages-toggle-row">
                  <span><strong>Only admins can edit group info</strong></span>
                  <input type="checkbox" checked={group.settings.onlyAdminsCanEditInfo} disabled={saving} onChange={() => void handleToggleSetting("onlyAdminsCanEditInfo")} />
                </label>
                <label className="messages-toggle-row">
                  <span><strong>Only admins can add participants</strong></span>
                  <input type="checkbox" checked={group.settings.onlyAdminsCanAddMembers} disabled={saving} onChange={() => void handleToggleSetting("onlyAdminsCanAddMembers")} />
                </label>
              </div>
            ) : null}

            <div className="new-group-review-members">
              <div className="new-group-review-members-head">
                <strong>Members ({members.length})</strong>
                {canAddMembers ? (
                  <button type="button" className="new-group-link-btn" onClick={() => setAddOpen((open) => !open)}>
                    <PersonAddOutlinedIcon fontSize="inherit" /> {addOpen ? "Close" : "Add member"}
                  </button>
                ) : null}
              </div>

              {addOpen && canAddMembers ? (
                <div className="new-group-step">
                  <label className="conversation-search new-group-search">
                    <SearchOutlinedIcon />
                    <input
                      value={contactQuery}
                      onChange={(e) => setContactQuery(e.target.value)}
                      placeholder="Search users to add"
                      aria-label="Search users to add"
                    />
                  </label>
                  <div className="new-group-review-list">
                    {loadingContacts ? (
                      <p className="new-group-state" role="status">Loading contacts…</p>
                    ) : contacts.length ? (
                      contacts.map((person) => (
                        <div key={person.uid} className="new-group-review-row">
                          <UserAvatarFrame name={person.displayName} image={person.avatar} size={34} />
                          <span className="new-group-person-meta">
                            <strong>{person.displayName}</strong>
                            <small>{person.piUsername ? `@${person.piUsername}` : person.username || "Member"}</small>
                          </span>
                          <button type="button" className="new-group-link-btn" disabled={saving} onClick={() => void handleAddMember(person)}>
                            Add
                          </button>
                        </div>
                      ))
                    ) : (
                      <p className="new-group-state">No available users to add.</p>
                    )}
                  </div>
                </div>
              ) : null}

              <div className="new-group-review-list">
                {members.map((member) => (
                  <div key={member.uid} className="new-group-review-row">
                    <UserAvatarFrame name={member.displayName} image={member.avatar} size={36} />
                    <span className="new-group-person-meta">
                      <strong>{member.displayName}{member.uid === viewerId ? " (You)" : ""}</strong>
                      <small>{member.isCreator ? "Creator" : member.role === "admin" ? "Admin" : "Member"}</small>
                    </span>
                    {isAdmin && !member.isCreator && member.uid !== viewerId ? (
                      <div className="new-group-row-actions">
                        <button type="button" className="new-group-link-btn" disabled={saving} onClick={() => void handleRoleToggle(member)}>
                          {member.role === "admin" ? "Demote" : "Make admin"}
                        </button>
                        <button type="button" className="new-group-link-btn" disabled={saving} onClick={() => void handleRemove(member)}>
                          Remove
                        </button>
                      </div>
                    ) : (
                      <span className={`new-group-role-badge${member.role === "admin" ? "" : " muted"}`}>
                        {member.role === "admin" ? "Admin" : "Member"}
                      </span>
                    )}
                  </div>
                ))}
              </div>
            </div>

            {statusMessage ? <p className="new-group-state" role="status">{statusMessage}</p> : null}
            {error ? <p className="new-group-state new-group-error" role="alert">{error}</p> : null}

            <footer className="new-group-footer">
              <button type="button" className="new-group-btn-secondary" disabled={saving} onClick={() => void handleLeave()}>
                Leave group
              </button>
              <button type="button" className="new-group-btn-primary" onClick={onClose}>
                Done
              </button>
            </footer>
          </div>
        ) : (
          <p className="new-group-state new-group-error" role="alert">{error || "Group unavailable."}</p>
        )}
      </section>
    </div>,
    document.body,
  );
};

export default GroupInfoSheet;
