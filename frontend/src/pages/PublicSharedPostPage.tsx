import { useEffect, useState } from "react";
import { useAuthContext } from "../contexts/AuthContext";
import { useSearchParams } from "react-router-dom";
import CloseOutlinedIcon from "@mui/icons-material/CloseOutlined";
import CommunityFeedPostCard from "../components/CommunityFeedPostCard";
import type { CommunityPost } from "../lib/communityApi";
import { axiosClient } from "../lib/axiosClient";
import "./publicSharedPost.css";

const PublicSharedPostPage = () => {
  const [params] = useSearchParams();
  const postId = params.get("post") || "";
  const { isAuthenticated, user } = useAuthContext();
  const [post, setPost] = useState<CommunityPost | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  const [popupOpen, setPopupOpen] = useState(false);
  const [loginOpen, setLoginOpen] = useState(false);

  useEffect(() => {
    let active = true;
    setUnavailable(false);
    if (!/^[a-f\d]{24}$/i.test(postId)) {
      setUnavailable(true);
      return () => { active = false; };
    }
    axiosClient.get<{ post: CommunityPost }>(`/community/posts/${encodeURIComponent(postId)}/public`)
      .then(({ data }) => { if (active && data.post?._id === postId) setPost(data.post); else if (active) setUnavailable(true); })
      .catch(() => { if (active) setUnavailable(true); });
    return () => { active = false; };
  }, [postId]);

  const loginHref = `/signin/start?returnTo=${encodeURIComponent(`/community/feed?post=${postId}`)}`;

  return <main className="public-shared-page">
    <header className="public-shared-topbar"><a href="/home" aria-label="SMAJ PI HUB home"><img src="/logo.png" alt="SMAJ PI HUB" /></a><span>Community post</span></header>
    <section className="public-shared-content">
      {unavailable ? <div className="public-shared-state"><h1>Post unavailable</h1><p>This post may have been deleted, restricted, or is no longer public.</p></div> : null}
      {post ? <div className="public-shared-post-wrap" onClickCapture={event => {
        if (isAuthenticated) return;
        const target = event.target as HTMLElement;
        const button = target.closest("button");
        if (!button) return;
        const label = button.getAttribute("aria-label") || "";
        const text = button.textContent || "";
        const guestAction = button.classList.contains("community-feed-like")
          || label.startsWith("Comments")
          || label === "Share post"
          || button.classList.contains("community-comment-send")
          || /^(Save post|Remove from saved posts|Share via)$/.test(text.trim());
        const protectedAction = button.classList.contains("community-follow-button")
          || button.classList.contains("community-comment-reply-button")
          || button.closest(".community-post-poll")
          || button.closest(".community-post-options-list") && !guestAction
          || button.classList.contains("community-feed-action") && !guestAction;
        if (protectedAction) {
          event.preventDefault();
          event.stopPropagation();
          setLoginOpen(true);
        }
      }}>
        <CommunityFeedPostCard post={post} viewerId={user?.uid} />
      </div> : null}
    </section>
    {popupOpen && post ? <div className="public-shared-overlay">
      <section className="public-shared-popup" role="dialog" aria-modal="true" aria-labelledby="public-shared-title">
        <button className="public-shared-close" type="button" aria-label="Close popup" onClick={() => setPopupOpen(false)}><CloseOutlinedIcon /></button>
        <div className="public-shared-author-avatar">
          {post.author.avatar ? <img src={post.author.avatar} alt={post.author.displayName} /> : <span>{(post.author.displayName || "P").slice(0,1).toUpperCase()}</span>}
        </div>
        <h1 id="public-shared-title">See this post in the app</h1>
        <p>Use the app to view all comments and discover more posts.</p>
        <a className="public-shared-open-app" href="/download">Open SMAJ PI HUB</a>
      </section>
    </div> : null}
    {loginOpen ? <div className="public-shared-login-backdrop" onClick={() => setLoginOpen(false)}>
      <section className="public-shared-login" role="dialog" aria-modal="true" aria-labelledby="public-shared-login-title" onClick={event => event.stopPropagation()}>
        <button type="button" aria-label="Close login prompt" onClick={() => setLoginOpen(false)}><CloseOutlinedIcon /></button>
        <h2 id="public-shared-login-title">Login with Pi</h2>
        <p>Sign in to repost, follow people, vote in polls, or use other protected features.</p>
        <a href={loginHref}>Continue with Pi</a>
      </section>
    </div> : null}
  </main>;
};
export default PublicSharedPostPage;
