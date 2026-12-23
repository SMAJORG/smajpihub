import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Link, useNavigate } from "react-router-dom";
import AddOutlinedIcon from "@mui/icons-material/AddOutlined";
import ArrowBackRoundedIcon from "@mui/icons-material/ArrowBackRounded";
import ChatOutlinedIcon from "@mui/icons-material/ChatOutlined";
import CloseRoundedIcon from "@mui/icons-material/CloseRounded";
import GroupAddOutlinedIcon from "@mui/icons-material/GroupAddOutlined";
import GroupsOutlinedIcon from "@mui/icons-material/GroupsOutlined";
import SearchOutlinedIcon from "@mui/icons-material/SearchOutlined";
import EditOutlinedIcon from "@mui/icons-material/EditOutlined";
import UserAvatarFrame from "./UserAvatarFrame";
import {
  addCommunityGroupMembers,
  createCommunityGroup,
  createCommunityPost,
  deleteCommunityGroup,
  getCommunityFeed,
  getCommunityGroups,
  openCommunityGroupChat,
  removeCommunityGroupMember,
  searchCommunityPeople,
  updateCommunityGroup,
  type CommunityGroup,
  type CommunityPersonSearchResult,
  type CommunityPost,
} from "../lib/communityApi";
import { showFeedback } from "../lib/feedback";

type Props = {
  viewerId?: string;
};

const CommunityGroupsPanel = ({ viewerId }: Props) => {
  const navigate = useNavigate();
  const [groups, setGroups] = useState<CommunityGroup[]>([]);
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
  const [openedGroupId, setOpenedGroupId] = useState<string | null>(null);
  const [editingGroup, setEditingGroup] = useState(false);
  const [editName, setEditName] = useState("");
  const [editDescription, setEditDescription] = useState("");
  const [savingEdit, setSavingEdit] = useState(false);
  const [groupPosts, setGroupPosts] = useState<CommunityPost[]>([]);
  const [loadingPosts, setLoadingPosts] = useState(false);
  const [postText, setPostText] = useState("");
  const [postingToGroup, setPostingToGroup] = useState(false);

  const openedGroup = groups.find(group => group._id === openedGroupId) ?? null;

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
    if (!openedGroupId) {
      setGroupPosts([]);
      setEditingGroup(false);
      setPostText("");
      return;
    }
    let cancelled = false;
    setLoadingPosts(true);
    void getCommunityFeed({ groupId: openedGroupId })
      .then(data => {
        if (!cancelled) setGroupPosts(data.posts || []);
      })
      .catch(() => {
        if (!cancelled) setGroupPosts([]);
      })
      .finally(() => {
        if (!cancelled) setLoadingPosts(false);
      });
    return () => {
      cancelled = true;
    };
  }, [openedGroupId]);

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
      setOpenedGroupId(created._id);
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
      if (uid === viewerId) {
        setOpenedGroupId(current => (current === groupId ? null : current));
      }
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
      setOpenedGroupId(current => (current === groupId ? null : current));
      showFeedback("Group deleted.", "success");
    } catch (failure: any) {
      showFeedback(failure?.response?.data?.message || "Could not delete group.", "error");
    } finally {
      setBusyGroupId(null);
    }
  };

  const handleSaveGroupEdit = async (event: FormEvent) => {
    event.preventDefault();
    if (!openedGroup) return;
    const trimmedName = editName.trim();
    if (trimmedName.length < 2) {
      showFeedback("Enter a group name (at least 2 characters).", "error");
      return;
    }
    setSavingEdit(true);
    try {
      const updated = await updateCommunityGroup(openedGroup._id, {
        name: trimmedName,
        description: editDescription.trim(),
      });
      setGroups(current => current.map(group => (group._id === updated._id ? updated : group)));
      setEditingGroup(false);
      showFeedback("Group updated.", "success");
    } catch (failure: any) {
      showFeedback(failure?.response?.data?.message || "Could not update group.", "error");
    } finally {
      setSavingEdit(false);
    }
  };

  const handleCreateGroupPost = async (event: FormEvent) => {
    event.preventDefault();
    if (!openedGroup) return;
    const trimmed = postText.trim();
    if (!trimmed) {
      showFeedback("Write a message to post in this group.", "error");
      return;
    }
    setPostingToGroup(true);
    try {
      const created = await createCommunityPost({
        content: trimmed,
        media: [],
        postType: "post",
        audience: "everyone",
        commentPolicy: "everyone",
        collaborators: [],
        brandPartnership: false,
        groupId: openedGroup._id,
      });
      setGroupPosts(current => [created, ...current]);
      setPostText("");
      showFeedback("Posted to group.", "success");
    } catch (failure: any) {
      showFeedback(failure?.response?.data?.message || "Could not publish group post.", "error");
    } finally {
      setPostingToGroup(false);
    }
  };

  const handleOpenGroupChat = async (groupId: string) => {
    setBusyGroupId(groupId);
    try {
      const conversation = await openCommunityGroupChat(groupId);
      navigate(`/messages?id=${encodeURIComponent(conversation._id)}`);
    } catch (failure: any) {
      showFeedback(failure?.response?.data?.message || "Could not open group chat.", "error");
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
            <article key={group._id} className="community-group-card" onClick={event => { if ((event.target as HTMLElement).closest("button, a, input, textarea")) return; setOpenedGroupId(group._id); }} role="button" tabIndex={0} onKeyDown={event => { if (event.key === "Enter" || event.key === " ") { event.preventDefault(); setOpenedGroupId(group._id); } }}>
              <div className="community-group-card-head">
                <div>
                  <h3><button type="button" className="community-group-open-link" onClick={event => { event.stopPropagation(); setOpenedGroupId(group._id); }}>{group.name}</button></h3>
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
                  className="primary"
                  disabled={isBusy}
                  onClick={() => void handleOpenGroupChat(group._id)}
                >
                  <ChatOutlinedIcon fontSize="small" />
                  <span>Message group</span>
                </button>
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
            <button type="button" aria-label="Back to groups" onClick={() => setOpenedGroupId(null)}><ArrowBackRoundedIcon /></button>
            <div><strong>{openedGroup.name}</strong><small>{openedGroup.memberCount} {openedGroup.memberCount === 1 ? "member" : "members"}</small></div>
            {openedGroup.creatorId === viewerId ? (
              <button
                type="button"
                className="community-group-edit-toggle"
                onClick={() => {
                  setEditName(openedGroup.name);
                  setEditDescription(openedGroup.description || "");
                  setEditingGroup(current => !current);
                }}
              >
                <EditOutlinedIcon fontSize="small" />
                <span>{editingGroup ? "Cancel" : "Edit"}</span>
              </button>
            ) : null}
          </header>
          <main className="community-group-fullscreen-content">
            <div className="community-group-fullscreen-intro">
              <span className="community-group-fullscreen-icon"><GroupsOutlinedIcon /></span>
              <h1>{openedGroup.name}</h1>
              <p>{openedGroup.description || "Welcome to your community group."}</p>
              <strong>{openedGroup.memberCount} {openedGroup.memberCount === 1 ? "member" : "members"}</strong>
              <button
                type="button"
                className="community-groups-create-btn"
                disabled={busyGroupId === openedGroup._id}
                onClick={() => void handleOpenGroupChat(openedGroup._id)}
              >
                <ChatOutlinedIcon fontSize="small" />
                <span>Open group chat</span>
              </button>
            </div>

            {editingGroup && openedGroup.creatorId === viewerId ? (
              <form className="community-groups-form" onSubmit={handleSaveGroupEdit}>
                <label className="community-groups-field">
                  <span>Group name</span>
                  <input
                    type="text"
                    value={editName}
                    onChange={event => setEditName(event.target.value)}
                    minLength={2}
                    maxLength={60}
                    required
                  />
                </label>
                <label className="community-groups-field">
                  <span>Description (optional)</span>
                  <textarea
                    value={editDescription}
                    onChange={event => setEditDescription(event.target.value)}
                    maxLength={240}
                    rows={2}
                  />
                </label>
                <div className="community-groups-form-actions">
                  <button type="button" className="secondary" onClick={() => setEditingGroup(false)}>Cancel</button>
                  <button type="submit" disabled={savingEdit}>{savingEdit ? "Saving…" : "Save changes"}</button>
                </div>
              </form>
            ) : null}

            <form className="community-group-post-form" onSubmit={handleCreateGroupPost}>
              <textarea
                value={postText}
                onChange={event => setPostText(event.target.value)}
                placeholder={`Share an update with ${openedGroup.name}…`}
                maxLength={2000}
                rows={3}
                aria-label={`Post to ${openedGroup.name}`}
              />
              <div className="community-groups-form-actions">
                <button type="submit" disabled={postingToGroup || !postText.trim()}>
                  {postingToGroup ? "Posting…" : "Post to group"}
                </button>
              </div>
            </form>

            <h2>Group posts</h2>
            {loadingPosts ? (
              <p className="community-groups-status" role="status">Loading group posts…</p>
            ) : groupPosts.length ? (
              <div className="community-group-posts-list">
                {groupPosts.map(post => (
                  <article key={post._id} className="community-group-post-card">
                    <div className="community-group-post-head">
                      <Link to={`/people/${encodeURIComponent(post.author.uid)}`} className="community-group-post-author">
                        <UserAvatarFrame
                          name={post.author.displayName}
                          image={post.author.avatar}
                          frame={post.author.activeAvatarFrame}
                          size={36}
                        />
                        <span>
                          <strong>{post.author.displayName}</strong>
                          <small>{new Date(post.createdAt).toLocaleDateString()}</small>
                        </span>
                      </Link>
                    </div>
                    <p className="community-group-post-body">{post.content}</p>
                  </article>
                ))}
              </div>
            ) : (
              <p className="community-groups-status">No posts in this group yet. Start the conversation above!</p>
            )}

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
