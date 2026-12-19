import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link } from "react-router-dom";
import AddOutlinedIcon from "@mui/icons-material/AddOutlined";
import ArrowBackRoundedIcon from "@mui/icons-material/ArrowBackRounded";
import CloseRoundedIcon from "@mui/icons-material/CloseRounded";
import GroupAddOutlinedIcon from "@mui/icons-material/GroupAddOutlined";
import GroupsOutlinedIcon from "@mui/icons-material/GroupsOutlined";
import SearchOutlinedIcon from "@mui/icons-material/SearchOutlined";
import UserAvatarFrame from "./UserAvatarFrame";
import {
  addCommunityGroupMembers,
  createCommunityGroup,
  deleteCommunityGroup,
  getCommunityGroups,
  removeCommunityGroupMember,
  searchCommunityPeople,
  type CommunityGroup,
  type CommunityPersonSearchResult,
} from "../lib/communityApi";
import { showFeedback } from "../lib/feedback";

type Props = {
  viewerId?: string;
};

const CommunityGroupsPanel = ({ viewerId }: Props) => {
  const [groups, setGroups] = useState<CommunityGroup[]>([]);
  const [openedGroup, setOpenedGroup] = useState<CommunityGroup | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [composerOpen, setComposerOpen] = useState(false);
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [selectedUsers, setSelectedUsers] = useState<CommunityPersonSearchResult[]>([]);
  const [memberQuery, setMemberQuery] = useState("");
  const [searchResults, setSearchResults] = useState<CommunityPersonSearchResult[]>([]);
  const [searching, setSearching] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [addingToGroupId, setAddingToGroupId] = useState<string | null>(null);
  const [inviteQuery, setInviteQuery] = useState("");
  const [inviteResults, setInviteResults] = useState<CommunityPersonSearchResult[]>([]);
  const [inviteSearching, setInviteSearching] = useState(false);
  const [busyGroupId, setBusyGroupId] = useState<string | null>(null);

  const loadGroups = useCallback(async () => {
    if (!viewerId) {
      setGroups([]);
      setLoading(false);
      return;
    }
    setLoading(true);
    setError("");
    try {
      setGroups(await getCommunityGroups());
    } catch {
      setError("Could not load community groups.");
    } finally {
      setLoading(false);
    }
  }, [viewerId]);

  useEffect(() => {
    void loadGroups();
  }, [loadGroups]);

  useEffect(() => {
    const trimmed = memberQuery.trim();
    if (!composerOpen || !trimmed) {
      setSearchResults([]);
      setSearching(false);
      return;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setSearching(true);
      void searchCommunityPeople(trimmed, controller.signal)
        .then(users => {
          if (!controller.signal.aborted) {
            setSearchResults(users.filter(person => person.uid !== viewerId));
          }
        })
        .catch(() => {
          if (!controller.signal.aborted) setSearchResults([]);
        })
        .finally(() => {
          if (!controller.signal.aborted) setSearching(false);
        });
    }, 200);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [composerOpen, memberQuery, viewerId]);

  useEffect(() => {
    const trimmed = inviteQuery.trim();
    if (!addingToGroupId || !trimmed) {
      setInviteResults([]);
      setInviteSearching(false);
      return;
    }
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      setInviteSearching(true);
      void searchCommunityPeople(trimmed, controller.signal)
        .then(users => {
          if (!controller.signal.aborted) {
            setInviteResults(users.filter(person => person.uid !== viewerId));
          }
        })
        .catch(() => {
          if (!controller.signal.aborted) setInviteResults([]);
        })
        .finally(() => {
          if (!controller.signal.aborted) setInviteSearching(false);
        });
    }, 200);
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [addingToGroupId, inviteQuery, viewerId]);

  const toggleSelectedUser = (person: CommunityPersonSearchResult) => {
    setSelectedUsers(current =>
      current.some(entry => entry.uid === person.uid)
        ? current.filter(entry => entry.uid !== person.uid)
        : [...current, person],
    );
  };

  const handleCreate = async (event: FormEvent) => {
    event.preventDefault();
    const trimmedName = name.trim();
    if (trimmedName.length < 2) {
      showFeedback("Enter a group name (at least 2 characters).", "error");
      return;
    }
    setSubmitting(true);
    try {
      const created = await createCommunityGroup({
        name: trimmedName,
        description: description.trim(),
        memberIds: selectedUsers.map(person => person.uid),
      });
      setGroups(current => [created, ...current]);
      setName("");
      setDescription("");
      setSelectedUsers([]);
      setMemberQuery("");
      setSearchResults([]);
      setComposerOpen(false);
      showFeedback(`Group "${created.name}" created.`, "success");
    } catch (failure: any) {
      showFeedback(failure?.response?.data?.message || "Could not create group.", "error");
    } finally {
      setSubmitting(false);
    }
  };

  const handleAddMember = async (groupId: string, uid: string) => {
    setBusyGroupId(groupId);
    try {
      const updated = await addCommunityGroupMembers(groupId, [uid]);
      setGroups(current => current.map(group => (group._id === groupId ? updated : group)));
      showFeedback("Member added to group.", "success");
    } catch (failure: any) {
      showFeedback(failure?.response?.data?.message || "Could not add member.", "error");
    } finally {
      setBusyGroupId(null);
    }
  };

  const handleRemoveMember = async (groupId: string, uid: string) => {
    setBusyGroupId(groupId);
    try {
      const updated = await removeCommunityGroupMember(groupId, uid);
      setGroups(current =>
        uid === viewerId
          ? current.filter(group => group._id !== groupId)
          : current.map(group => (group._id === groupId ? updated : group)),
      );
      showFeedback(uid === viewerId ? "Left group." : "Member removed.", "success");
    } catch (failure: any) {
      showFeedback(failure?.response?.data?.message || "Could not update group members.", "error");
    } finally {
      setBusyGroupId(null);
    }
  };

  const handleDeleteGroup = async (groupId: string) => {
    setBusyGroupId(groupId);
    try {
      await deleteCommunityGroup(groupId);
      setGroups(current => current.filter(group => group._id !== groupId));
      showFeedback("Group deleted.", "success");
    } catch (failure: any) {
      showFeedback(failure?.response?.data?.message || "Could not delete group.", "error");
    } finally {
      setBusyGroupId(null);
    }
  };

  return (
    <section className="community-groups-panel" aria-label="Community groups">
      <div className="community-groups-header">
        <div>
          <h2>Community groups</h2>
          <p>Create groups and add existing SMAJ members.</p>
        </div>
        <button
          type="button"
          className="community-groups-create-btn"
          onClick={() => setComposerOpen(open => !open)}
        >
          <AddOutlinedIcon fontSize="small" />
          <span>{composerOpen ? "Close" : "Create group"}</span>
        </button>
      </div>

      {composerOpen ? (
        <form className="community-groups-form" onSubmit={handleCreate}>
          <label className="community-groups-field">
            <span>Group name</span>
            <input
              type="text"
              value={name}
              onChange={event => setName(event.target.value)}
              placeholder="e.g. Pi Builders"
              minLength={2}
              maxLength={60}
              required
            />
          </label>
          <label className="community-groups-field">
            <span>Description (optional)</span>
            <textarea
              value={description}
              onChange={event => setDescription(event.target.value)}
              placeholder="What is this group about?"
              maxLength={240}
              rows={2}
            />
          </label>
          <div className="community-groups-field">
            <span>Add existing users</span>
            <div className="community-groups-search-box">
              <SearchOutlinedIcon fontSize="small" aria-hidden="true" />
              <input
                type="search"
                value={memberQuery}
                onChange={event => setMemberQuery(event.target.value)}
                placeholder="Search existing users by name or @username"
                aria-label="Search existing users to add"
              />
            </div>
            {selectedUsers.length ? (
              <div className="community-groups-selected" aria-label="Selected group members">
                {selectedUsers.map(person => (
                  <span key={person.uid} className="community-groups-chip">
                    <span>{person.displayName}</span>
                    <button
                      type="button"
                      aria-label={`Remove ${person.displayName}`}
                      onClick={() => toggleSelectedUser(person)}
                    >
                      <CloseRoundedIcon fontSize="inherit" />
                    </button>
                  </span>
                ))}
              </div>
            ) : null}
            {memberQuery.trim() ? (
              <div className="community-groups-picker-list" role="region" aria-label="Matching existing users">
                {searching ? (
                  <p className="community-groups-status">Searching existing users…</p>
                ) : searchResults.length ? (
                  searchResults.map(person => {
                    const added = selectedUsers.some(entry => entry.uid === person.uid);
                    return (
                      <div key={person.uid} className="community-groups-picker-row">
                        <UserAvatarFrame name={person.displayName} image={person.avatar} frame={person.activeAvatarFrame} size={36} />
                        <div className="community-groups-picker-meta">
                          <strong>{person.displayName}</strong>
                          <small>@{person.piUsername || person.username || person.uid}</small>
                        </div>
                        <button
                          type="button"
                          className={added ? "added" : ""}
                          onClick={() => toggleSelectedUser(person)}
                        >
                          {added ? "Added" : "Add"}
                        </button>
                      </div>
                    );
                  })
                ) : (
                  <p className="community-groups-status">No matching existing users found.</p>
                )}
              </div>
            ) : null}
          </div>
          <div className="community-groups-form-actions">
            <button type="button" className="secondary" onClick={() => setComposerOpen(false)}>Cancel</button>
            <button type="submit" disabled={submitting}>{submitting ? "Creating…" : "Create group"}</button>
          </div>
        </form>
      ) : null}

      {loading ? <p className="community-feed-loading" role="status">Loading groups…</p> : null}
      {!loading && error ? (
        <div className="private-state compact">
          <p>{error}</p>
          <button type="button" className="community-load-more" onClick={() => void loadGroups()}>Retry</button>
        </div>
      ) : null}
      {!loading && !error && !groups.length ? (
        <div className="private-state compact">
          <GroupsOutlinedIcon aria-hidden="true" />
          <h2>No groups yet</h2>
          <p>Create a group and add existing SMAJ users to collaborate together.</p>
        </div>
      ) : null}

      <div className="community-groups-list">
        {groups.map(group => {
          const isCreator = group.creatorId === viewerId;
          const isBusy = busyGroupId === group._id;
          const invitingHere = addingToGroupId === group._id;
          return (
            <article key={group._id} className="community-group-card" onClick={event => { if ((event.target as HTMLElement).closest("button, a, input, textarea")) return; setOpenedGroup(group); }} role="button" tabIndex={0} onKeyDown={event => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); setOpenedGroup(group); } }}>
              <div className="community-group-card-head">
                <div>
                  <h3><button type="button" className="community-group-open-link" onClick={event => { event.stopPropagation(); setOpenedGroup(group); }}>{group.name}</button></h3>
                  {group.description ? <p>{group.description}</p> : null}
                </div>
                <span className="community-group-count">{group.memberCount} {group.memberCount === 1 ? "member" : "members"}</span>
              </div>

              <div className="community-group-members">
                {group.members.map(member => (
                  <div key={member.uid} className="community-group-member-chip">
                    <Link to={`/people/${encodeURIComponent(member.uid)}`}>
                      <UserAvatarFrame name={member.displayName} image={member.avatar} frame={member.activeAvatarFrame} size={26} />
                      <span>{member.displayName}</span>
                    </Link>
                    {member.uid === group.creatorId ? <em>Creator</em> : isCreator ? (
                      <button
                        type="button"
                        disabled={isBusy}
                        aria-label={`Remove ${member.displayName} from ${group.name}`}
                        onClick={() => void handleRemoveMember(group._id, member.uid)}
                      >
                        <CloseRoundedIcon fontSize="inherit" />
                      </button>
                    ) : null}
                  </div>
                ))}
              </div>

              <div className="community-group-actions">
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => {
                    setInviteQuery("");
                    setInviteResults([]);
                    setAddingToGroupId(invitingHere ? null : group._id);
                  }}
                >
                  <GroupAddOutlinedIcon fontSize="small" />
                  <span>{invitingHere ? "Done adding" : "Add existing user"}</span>
                </button>
                {!isCreator && viewerId ? (
                  <button type="button" className="danger" disabled={isBusy} onClick={() => void handleRemoveMember(group._id, viewerId)}>
                    Leave group
                  </button>
                ) : null}
                {isCreator ? (
                  <button type="button" className="danger" disabled={isBusy} onClick={() => void handleDeleteGroup(group._id)}>
                    Delete group
                  </button>
                ) : null}
              </div>

              {invitingHere ? (
                <div className="community-groups-invite-box">
                  <div className="community-groups-search-box">
                    <SearchOutlinedIcon fontSize="small" aria-hidden="true" />
                    <input
                      type="search"
                      value={inviteQuery}
                      onChange={event => setInviteQuery(event.target.value)}
                      placeholder="Search existing users to add to this group"
                      aria-label={`Search existing users to add to ${group.name}`}
                    />
                  </div>
                  {inviteQuery.trim() ? (
                    <div className="community-groups-picker-list">
                      {inviteSearching ? (
                        <p className="community-groups-status">Searching existing users…</p>
                      ) : inviteResults.length ? (
                        inviteResults.map(person => {
                          const alreadyMember = group.memberIds.includes(person.uid);
                          return (
                            <div key={person.uid} className="community-groups-picker-row">
                              <UserAvatarFrame name={person.displayName} image={person.avatar} frame={person.activeAvatarFrame} size={32} />
                              <div className="community-groups-picker-meta">
                                <strong>{person.displayName}</strong>
                                <small>@{person.piUsername || person.username || person.uid}</small>
                              </div>
                              <button
                                type="button"
                                className={alreadyMember ? "added" : ""}
                                disabled={alreadyMember || isBusy}
                                onClick={() => void handleAddMember(group._id, person.uid)}
                              >
                                {alreadyMember ? "Member" : "Add"}
                              </button>
                            </div>
                          );
                        })
                      ) : (
                        <p className="community-groups-status">No matching existing users found.</p>
                      )}
                    </div>
                  ) : null}
                </div>
              ) : null}
            </article>
          );
        })}
      </div>
      {openedGroup ? (
        <div className="community-group-fullscreen" role="dialog" aria-modal="true" aria-label={`${openedGroup.name} group`}>
          <header className="community-group-fullscreen-header">
            <button type="button" aria-label="Back to groups" onClick={() => setOpenedGroup(null)}><ArrowBackRoundedIcon /></button>
            <div><strong>{openedGroup.name}</strong><small>{openedGroup.memberCount} members</small></div>
          </header>
          <main className="community-group-fullscreen-content">
            <div className="community-group-fullscreen-intro">
              <span className="community-group-fullscreen-icon"><GroupsOutlinedIcon /></span>
              <h1>{openedGroup.name}</h1>
              <p>{openedGroup.description || "Welcome to your community group."}</p>
              <strong>{openedGroup.memberCount} members</strong>
            </div>
            <h2>Group members</h2>
            <div className="community-group-fullscreen-members">
              {openedGroup.members.map(member => (
                <Link key={member.uid} to={`/people/${encodeURIComponent(member.uid)}`}>
                  <UserAvatarFrame name={member.displayName} image={member.avatar} frame={member.activeAvatarFrame} size={44} />
                  <span><strong>{member.displayName}</strong><small>{member.uid === openedGroup.creatorId ? "Group creator" : "Member"}</small></span>
                </Link>
              ))}
            </div>
          </main>
        </div>
      ) : null}
    </section>
  );
};

export default CommunityGroupsPanel;
