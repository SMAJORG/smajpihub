import { useCallback, useEffect, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import ArrowBackOutlinedIcon from "@mui/icons-material/ArrowBackOutlined";
import GroupsOutlinedIcon from "@mui/icons-material/GroupsOutlined";
import UserAvatarFrame from "./UserAvatarFrame";
import {
  getManagedGroup,
  getManagedGroupMembers,
  leaveManagedGroup,
  removeManagedGroupMember,
  setManagedGroupMemberRole,
  updateManagedGroup,
  type ManagedGroupDetails,
  type ManagedGroupMember,
} from "../lib/communityApi";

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
  const [saving, setSaving] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const [g, m] = await Promise.all([getManagedGroup(groupId), getManagedGroupMembers(groupId)]);
      setGroup(g);
      setMembers(m.members || []);
      setEditName(g.name);
      setEditDescription(g.description || "");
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

  const creatorName = members.find((m) => m.isCreator)?.displayName || "";
  const isAdmin = group?.myRole === "admin";
  const canEditInfo = Boolean(group && (!group.settings.onlyAdminsCanEditInfo || isAdmin));

  const handleSaveInfo = async (event: FormEvent) => {
    event.preventDefault();
    if (!group || saving) return;
    setSaving(true);
    setStatusMessage("");
    setError("");
    try {
      const updated = await updateManagedGroup(groupId, { name: editName.trim(), description: editDescription.trim() });
      setGroup(updated);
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
    if (!isAdmin || member.isCreator || saving) return;
    setSaving(true);
    setError("");
    try {
      await removeManagedGroupMember(groupId, member.uid);
      setMembers((current) => current.filter((m) => m.uid !== member.uid));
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
                {group.imageUrl ? <img src={group.imageUrl} alt={group.name} /> : <GroupsOutlinedIcon />}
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
              <div className="new-group-review-members-head"><strong>Members ({members.length})</strong></div>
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
