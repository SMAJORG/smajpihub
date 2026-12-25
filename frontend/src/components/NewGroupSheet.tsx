import { useEffect, useRef, useState, type ChangeEvent } from "react";
import { createPortal } from "react-dom";
import ArrowBackOutlinedIcon from "@mui/icons-material/ArrowBackOutlined";
import CheckRoundedIcon from "@mui/icons-material/CheckRounded";
import CloseOutlinedIcon from "@mui/icons-material/CloseOutlined";
import GroupsOutlinedIcon from "@mui/icons-material/GroupsOutlined";
import PhotoCameraOutlinedIcon from "@mui/icons-material/PhotoCameraOutlined";
import SearchOutlinedIcon from "@mui/icons-material/SearchOutlined";
import UserAvatarFrame from "./UserAvatarFrame";
import { createWhatsAppGroup, getGroupContacts, type CommunityPersonSearchResult } from "../lib/communityApi";

const MAX_GROUP_NAME = 60;
const MAX_GROUP_DESCRIPTION = 240;
const MAX_GROUP_IMAGE_BYTES = 5 * 1024 * 1024;
const ALLOWED_IMAGE_TYPES = new Set(["image/png", "image/jpeg", "image/webp"]);

type Props = {
  viewerId?: string;
  viewerName?: string;
  viewerAvatar?: string;
  onClose: () => void;
  onCreated?: (conversation: { _id: string; groupId?: string; participantName: string; profileImage?: string; contextType: "group"; memberCount: number; updatedAt: string; lastMessage?: string }) => void;
};

const NewGroupSheet = ({ viewerId, viewerName, viewerAvatar, onClose, onCreated }: Props) => {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<CommunityPersonSearchResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [selected, setSelected] = useState<CommunityPersonSearchResult[]>([]);
  const [step, setStep] = useState<"participants" | "details" | "review">("participants");
  const [groupName, setGroupName] = useState("");
  const [groupDescription, setGroupDescription] = useState("");
  const [groupImagePreview, setGroupImagePreview] = useState("");
  const [detailsError, setDetailsError] = useState("");
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState("");
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const trimmed = query.trim();
    const controller = new AbortController();
    const delay = trimmed ? 200 : 0;
    const timer = window.setTimeout(() => {
      setLoading(true);
      setError("");
      void getGroupContacts(trimmed, controller.signal)
        .then((users) => {
          if (!controller.signal.aborted) {
            setResults(users.filter((person) => person.uid !== viewerId));
          }
        })
        .catch(() => {
          if (!controller.signal.aborted) {
            setResults([]);
            setError("Could not load registered contacts right now.");
          }
        })
        .finally(() => {
          if (!controller.signal.aborted) setLoading(false);
        });
    }, delay);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [query, viewerId]);

  const toggleParticipant = (person: CommunityPersonSearchResult) => {
    setSelected((current) =>
      current.some((item) => item.uid === person.uid)
        ? current.filter((item) => item.uid !== person.uid)
        : [...current, person],
    );
  };

  const removeParticipant = (uid: string) => {
    setSelected((current) => current.filter((item) => item.uid !== uid));
  };

  const handleImagePick = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (!ALLOWED_IMAGE_TYPES.has(file.type)) {
      setDetailsError("Please select a PNG, JPG, or WebP image.");
      return;
    }
    if (file.size > MAX_GROUP_IMAGE_BYTES) {
      setDetailsError("Group image must be 5 MB or smaller.");
      return;
    }
    setDetailsError("");
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === "string") setGroupImagePreview(reader.result);
    };
    reader.onerror = () => {
      setDetailsError("Could not read the selected image file.");
    };
    reader.readAsDataURL(file);
  };

  const handleAdvanceToReview = () => {
    const trimmed = groupName.trim();
    if (trimmed.length < 2) {
      setDetailsError("Group name must be at least 2 characters.");
      return;
    }
    if (trimmed.length > MAX_GROUP_NAME) {
      setDetailsError(`Group name must be ${MAX_GROUP_NAME} characters or fewer.`);
      return;
    }
    if (groupDescription.trim().length > MAX_GROUP_DESCRIPTION) {
      setDetailsError(`Description must be ${MAX_GROUP_DESCRIPTION} characters or fewer.`);
      return;
    }
    setDetailsError("");
    setCreateError("");
    setStep("review");
  };

  const handleConfirmCreate = async () => {
    const trimmedName = groupName.trim();
    if (trimmedName.length < 2 || creating) return;
    setCreating(true);
    setCreateError("");
    try {
      const result = await createWhatsAppGroup({
        name: trimmedName,
        description: groupDescription.trim(),
        ...(groupImagePreview ? { imageDataUrl: groupImagePreview } : {}),
        memberIds: selected.map((person) => person.uid),
      });
      onCreated?.({ ...result.conversation, groupId: result.conversation.groupId || result.group._id });
      onClose();
    } catch (failure: any) {
      setCreateError(failure?.response?.data?.message || "Could not create group. Please try again.");
    } finally {
      setCreating(false);
    }
  };

  return createPortal(
    <div className="messages-sheet-backdrop messages-group-sheet-backdrop" role="presentation" onClick={onClose}>
      <section
        className="messages-bottom-sheet messages-new-group-shell"
        role="dialog"
        aria-modal="true"
        aria-label="New group"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="messages-sheet-grip" />
        <header className="messages-new-group-header">
          <button
            type="button"
            aria-label={step === "review" ? "Back to group details" : step === "details" ? "Back to participants" : "Close new group"}
            onClick={() => {
              if (step === "review") setStep("details");
              else if (step === "details") setStep("participants");
              else onClose();
            }}
          >
            <ArrowBackOutlinedIcon />
          </button>
          <div>
            <h2>{step === "review" ? "Review group" : step === "details" ? "Group details" : "New group"}</h2>
            <small>
              {selected.length
                ? `${selected.length} selected · ${selected.length + 1} total with you`
                : "Select participants to add"}
            </small>
          </div>
        </header>

        {step === "participants" ? (
          <div className="new-group-step">
            <label className="conversation-search new-group-search">
              <SearchOutlinedIcon />
              <input
                autoFocus
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search users by name or @username"
                aria-label="Search participants"
              />
            </label>

            {selected.length ? (
              <div className="new-group-chips" role="list" aria-label="Selected participants">
                {selected.map((person) => (
                  <span key={person.uid} className="new-group-chip" role="listitem">
                    <UserAvatarFrame
                      name={person.displayName}
                      image={person.avatar}
                      frame={person.activeAvatarFrame}
                      size={22}
                    />
                    <span className="new-group-chip-name">{person.displayName}</span>
                    <button
                      type="button"
                      aria-label={`Remove ${person.displayName}`}
                      onClick={() => removeParticipant(person.uid)}
                    >
                      <CloseOutlinedIcon fontSize="inherit" />
                    </button>
                  </span>
                ))}
              </div>
            ) : null}

            <div className="new-group-results" role="listbox" aria-label="Available participants" aria-multiselectable="true">
              {loading ? (
                <p className="new-group-state" role="status">{query.trim() ? "Searching registered users…" : "Loading registered users…"}</p>
              ) : error ? (
                <p className="new-group-state new-group-error" role="alert">{error}</p>
              ) : results.length ? (
                results.map((person) => {
                  const isSelected = selected.some((item) => item.uid === person.uid);
                  const handle = person.piUsername || person.username || person.uid;
                  return (
                    <button
                      key={person.uid}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      className={`new-group-person-row${isSelected ? " selected" : ""}`}
                      onClick={() => toggleParticipant(person)}
                    >
                      <UserAvatarFrame
                        name={person.displayName}
                        image={person.avatar}
                        frame={person.activeAvatarFrame}
                        size={40}
                      />
                      <span className="new-group-person-meta">
                        <strong>{person.displayName}</strong>
                        <small>@{handle}</small>
                      </span>
                      <span className={`new-group-check${isSelected ? " checked" : ""}`} aria-hidden="true">
                        {isSelected ? <CheckRoundedIcon fontSize="small" /> : null}
                      </span>
                    </button>
                  );
                })
              ) : (
                <p className="new-group-state">{query.trim() ? `No registered users matched “${query.trim()}”.` : "No other registered users available yet."}</p>
              )}
            </div>

            <footer className="new-group-footer">
              <button type="button" className="new-group-btn-secondary" onClick={onClose}>
                Cancel
              </button>
              <button
                type="button"
                className="new-group-btn-primary"
                disabled={!selected.length}
                onClick={() => setStep("details")}
              >
                Next ({selected.length})
              </button>
            </footer>
          </div>
        ) : step === "details" ? (
          <div className="new-group-step new-group-details">
            <div className="new-group-avatar-picker">
              <button
                type="button"
                className="new-group-avatar-trigger"
                aria-label={groupImagePreview ? "Change group photo" : "Add group photo"}
                onClick={() => fileInputRef.current?.click()}
              >
                {groupImagePreview ? (
                  <img src={groupImagePreview} alt="Group photo preview" />
                ) : (
                  <PhotoCameraOutlinedIcon />
                )}
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                hidden
                onChange={handleImagePick}
              />
              <div className="new-group-avatar-copy">
                <strong>Group photo (optional)</strong>
                <small>PNG, JPG, or WebP up to 5 MB</small>
                {groupImagePreview ? (
                  <button type="button" className="new-group-link-btn" onClick={() => setGroupImagePreview("")}>
                    Remove photo
                  </button>
                ) : null}
              </div>
            </div>

            <label className="new-group-field">
              <span>
                <strong>Group name *</strong>
                <small>{groupName.length}/{MAX_GROUP_NAME}</small>
              </span>
              <input
                autoFocus
                type="text"
                value={groupName}
                maxLength={MAX_GROUP_NAME}
                onChange={(event) => {
                  setGroupName(event.target.value);
                  if (detailsError) setDetailsError("");
                }}
                placeholder="e.g. Pi Core Builders"
              />
            </label>

            <label className="new-group-field">
              <span>
                <strong>Description (optional)</strong>
                <small>{groupDescription.length}/{MAX_GROUP_DESCRIPTION}</small>
              </span>
              <textarea
                value={groupDescription}
                maxLength={MAX_GROUP_DESCRIPTION}
                rows={3}
                onChange={(event) => {
                  setGroupDescription(event.target.value);
                  if (detailsError) setDetailsError("");
                }}
                placeholder="What is this group about?"
              />
            </label>

            {detailsError ? <p className="new-group-state new-group-error" role="alert">{detailsError}</p> : null}

            <footer className="new-group-footer">
              <button type="button" className="new-group-btn-secondary" onClick={() => setStep("participants")}>
                Back
              </button>
              <button
                type="button"
                className="new-group-btn-primary"
                disabled={groupName.trim().length < 2}
                onClick={handleAdvanceToReview}
              >
                Review
              </button>
            </footer>
          </div>
        ) : (
          <div className="new-group-step new-group-review">
            <div className="new-group-review-card">
              <span className="new-group-review-avatar" aria-hidden={!groupImagePreview}>
                {groupImagePreview ? (
                  <img src={groupImagePreview} alt={`${groupName.trim()} photo`} />
                ) : (
                  <GroupsOutlinedIcon />
                )}
              </span>
              <div className="new-group-review-info">
                <strong>{groupName.trim()}</strong>
                <p>{groupDescription.trim() || "No description added."}</p>
                <span className="new-group-review-count">
                  {selected.length + 1} member{selected.length + 1 === 1 ? "" : "s"}
                </span>
              </div>
            </div>

            <div className="new-group-review-members" aria-label="Group members preview">
              <div className="new-group-review-members-head">
                <strong>Participants</strong>
                <button type="button" className="new-group-link-btn" onClick={() => setStep("participants")}>
                  Edit members
                </button>
              </div>
              <div className="new-group-review-list">
                <div className="new-group-review-row">
                  <UserAvatarFrame name={viewerName || "You"} image={viewerAvatar} size={36} />
                  <span className="new-group-person-meta">
                    <strong>{viewerName || "You"}</strong>
                    <small>Creator</small>
                  </span>
                  <span className="new-group-role-badge">Admin</span>
                </div>
                {selected.map((person) => (
                  <div key={person.uid} className="new-group-review-row">
                    <UserAvatarFrame
                      name={person.displayName}
                      image={person.avatar}
                      frame={person.activeAvatarFrame}
                      size={36}
                    />
                    <span className="new-group-person-meta">
                      <strong>{person.displayName}</strong>
                      <small>@{person.piUsername || person.username || person.uid}</small>
                    </span>
                    <span className="new-group-role-badge muted">Member</span>
                  </div>
                ))}
              </div>
            </div>

            {createError ? <p className="new-group-state new-group-error" role="status">{createError}</p> : null}

            <footer className="new-group-footer">
              <button type="button" className="new-group-btn-secondary" disabled={creating} onClick={() => setStep("details")}>
                Edit details
              </button>
              <button type="button" className="new-group-btn-primary" disabled={creating} onClick={handleConfirmCreate}>
                {creating ? "Creating…" : "Create Group"}
              </button>
            </footer>
          </div>
        )}
      </section>
    </div>,
    document.body,
  );
};

export default NewGroupSheet;
