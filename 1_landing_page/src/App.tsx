import { useEffect, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import Navbar, { type ModalType } from './components/Navbar';
import Hero from './components/Hero';
import ActionModal from './components/ActionModal';
import {
  buildAuthRedirectUrl,
  buildChatRedirectUrl,
  getApiBaseUrl,
  getChatBaseUrl,
  isCrossOriginUrl,
} from './config/urls';
import { auth } from './lib/firebase';

const HERO_VIDEO_URL =
  'https://d8j0ntlcm91z4.cloudfront.net/user_38xzZboKViGWJOttwIXH07lWA1P/hf_20260210_031346_d87182fb-b0af-4273-84d1-c6fd17d6bf0f.mp4';

export default function App() {
  const [activeModal, setActiveModal] = useState<ModalType>(null);
  const [modalContext, setModalContext] = useState<string | undefined>(undefined);
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [hasServerSession, setHasServerSession] = useState(false);

  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (user) => {
      setFirebaseUser(user);
    });

    const apiBase = getApiBaseUrl();
    fetch(`${apiBase}/api/auth/session`, { credentials: 'include' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data: { authenticated?: boolean } | null) => {
        if (data?.authenticated) setHasServerSession(true);
      })
      .catch(() => {
        // Offline or unreachable backend; rely on Firebase client auth state
      });

    return () => unsubscribe();
  }, []);

  const redirectToWorkspace = async () => {
    const chatBase = getChatBaseUrl();
    const crossOrigin = isCrossOriginUrl(chatBase, window.location.origin);

    if (crossOrigin && firebaseUser) {
      try {
        const idToken = await firebaseUser.getIdToken();
        const apiBase = getApiBaseUrl();
        const res = await fetch(`${apiBase}/api/auth/handoff`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          credentials: 'include',
        });
        if (res.ok) {
          const data = (await res.json()) as { ticket?: string };
          if (data.ticket) {
            window.location.href = buildChatRedirectUrl(data.ticket);
            return;
          }
        }
      } catch {
        // Fall through to standard workspace URL
      }
    }

    window.location.href = buildChatRedirectUrl();
  };

  const handleOpenModal = (modal: ModalType, contextLabel?: string) => {
    if (modal === 'signin' || modal === 'get-started') {
      if (firebaseUser || hasServerSession) {
        void redirectToWorkspace();
        return;
      }
      const mode = modal === 'signin' ? 'signin' : 'signup';
      window.location.href = buildAuthRedirectUrl(mode);
      return;
    }

    setModalContext(contextLabel);
    setActiveModal(modal);
  };

  return (
    <div id="home" className="relative min-h-screen w-full overflow-hidden bg-[#090612]">
      {/* Full-Screen Opaque HTML5 Video Background */}
      <video
        className="absolute inset-0 w-full h-full min-h-screen object-cover pointer-events-none"
        src={HERO_VIDEO_URL}
        autoPlay
        loop
        muted
        playsInline
        aria-hidden="true"
      />

      {/* Top Overlay Navbar */}
      <Navbar onOpenModal={handleOpenModal} />

      {/* Centered Hero Content */}
      <Hero onOpenModal={handleOpenModal} />

      {/* Interactive Dialogs */}
      <ActionModal
        activeModal={activeModal}
        contextLabel={modalContext}
        onClose={() => setActiveModal(null)}
        onSwitchModal={(next) => handleOpenModal(next)}
      />
    </div>
  );
}
