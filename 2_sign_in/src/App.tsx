import React, { useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { Circle, Chrome, Github, Eye, EyeOff, Check } from 'lucide-react';
import {
  createUserWithEmailAndPassword,
  onAuthStateChanged,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  updateProfile,
  type User,
} from 'firebase/auth';
import {
  auth,
  githubProvider,
  googleProvider,
  syncUserProfileToFirestore,
} from './lib/firebase';
import {
  buildWorkspaceRedirectUrl,
  getApiBaseUrl,
  getChatBaseUrl,
  getLandingBaseUrl,
  isCrossOriginUrl,
} from './config/urls';

type AuthMode = 'signin' | 'signup' | 'reset';

const containerVariants = {
  hidden: { opacity: 0 },
  visible: {
    opacity: 1,
    transition: {
      staggerChildren: 0.15,
      delayChildren: 0.2,
    },
  },
};

const itemVariants = {
  hidden: { opacity: 0, y: 10 },
  visible: {
    opacity: 1,
    y: 0,
    transition: { duration: 0.5 },
  },
};

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function formatFirebaseAuthError(error: unknown): string {
  const code =
    typeof error === 'object' && error !== null && 'code' in error
      ? String((error as { code?: string }).code || '')
      : '';
  switch (code) {
    case 'auth/email-already-in-use':
      return 'An account with this email already exists. Please sign in instead.';
    case 'auth/invalid-email':
      return 'Please enter a valid email address.';
    case 'auth/weak-password':
      return 'Password must contain at least 8 characters.';
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Invalid email or password. Please check your credentials and try again.';
    case 'auth/too-many-requests':
      return 'Too many failed attempts. Please wait a few minutes or reset your password.';
    case 'auth/popup-closed-by-user':
      return 'Sign-in popup was closed before completing authentication.';
    case 'auth/popup-blocked':
      return 'Sign-in popup was blocked by your browser. Please allow popups and retry.';
    case 'auth/account-exists-with-different-credential':
      return 'An account already exists with this email using a different sign-in method.';
    case 'auth/operation-not-allowed':
      return 'This sign-in provider is not yet enabled in Firebase Authentication Console.';
    default:
      return error instanceof Error
        ? error.message
        : 'Authentication failed. Please try again.';
  }
}

export default function App() {
  const initialParams = new URLSearchParams(window.location.search);
  const initialModeParam = initialParams.get('mode');
  const redirectParam = initialParams.get('redirect');

  const [mode, setMode] = useState<AuthMode>(() => {
    if (initialModeParam === 'signin') return 'signin';
    if (initialModeParam === 'reset') return 'reset';
    return 'signup';
  });
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [statusMessage, setStatusMessage] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [isSubmitted, setIsSubmitted] = useState(false);
  const isSubmittingRef = useRef(false);
  const redirectStartedRef = useRef(false);

  const establishSessionAndRedirect = async (
    user: User,
    nameParts?: { firstName?: string; lastName?: string }
  ) => {
    const idToken = await user.getIdToken();
    const apiBase = getApiBaseUrl();

    try {
      await syncUserProfileToFirestore(user, nameParts);
    } catch {
      // Server session endpoint also syncs profile
    }

    const sessionRes = await fetch(`${apiBase}/api/auth/session`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'include',
      body: JSON.stringify({
        idToken,
        firstName: nameParts?.firstName,
        lastName: nameParts?.lastName,
        displayName: user.displayName || undefined,
      }),
    });

    if (!sessionRes.ok) {
      const errBody = (await sessionRes.json().catch(() => ({}))) as {
        error?: string;
      };
      throw new Error(errBody.error || 'Failed to establish secure session.');
    }

    let handoffTicket: string | undefined;
    if (isCrossOriginUrl(getChatBaseUrl())) {
      const handoffRes = await fetch(`${apiBase}/api/auth/handoff`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        credentials: 'include',
      });
      if (handoffRes.ok) {
        const handoffData = (await handoffRes.json()) as { ticket?: string };
        handoffTicket = handoffData.ticket;
      }
    }

    redirectStartedRef.current = true;
    const destination = buildWorkspaceRedirectUrl(redirectParam, handoffTicket);
    window.location.href = destination;
  };

  // Redirect already-authenticated users straight to the workspace
  useEffect(() => {
    let active = true;
    let unsubscribe: (() => void) | null = null;

    const init = async () => {
      await auth.authStateReady().catch(() => undefined);
      if (!active) return;
      unsubscribe = onAuthStateChanged(auth, async (user) => {
        if (
          !active ||
          !user ||
          isSubmittingRef.current ||
          redirectStartedRef.current
        ) {
          return;
        }
        try {
          await establishSessionAndRedirect(user);
        } catch {
          redirectStartedRef.current = false;
          // Stay on auth page if session creation fails
        }
      });
    };

    void init();

    return () => {
      active = false;
      if (unsubscribe) unsubscribe();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleSubmit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (isSubmitting) return;

    const trimmedEmail = email.trim();
    if (!EMAIL_REGEX.test(trimmedEmail)) {
      setStatusMessage({
        type: 'error',
        text: 'Please enter a valid email address.',
      });
      return;
    }

    if (mode === 'reset') {
      setIsSubmitting(true);
      setStatusMessage(null);
      try {
        await sendPasswordResetEmail(auth, trimmedEmail);
        setIsSubmitted(true);
        setStatusMessage({
          type: 'success',
          text: `Password reset instructions have been sent to ${trimmedEmail}. Check your inbox.`,
        });
      } catch (err) {
        setStatusMessage({
          type: 'error',
          text: formatFirebaseAuthError(err),
        });
      } finally {
        setIsSubmitting(false);
      }
      return;
    }

    if (mode === 'signup' && (!firstName.trim() || !lastName.trim())) {
      setStatusMessage({
        type: 'error',
        text: 'Please fill in your first and last name.',
      });
      return;
    }

    if (password.length < 8) {
      setStatusMessage({
        type: 'error',
        text: 'Password must contain at least 8 symbols.',
      });
      return;
    }

    isSubmittingRef.current = true;
    setIsSubmitting(true);
    setStatusMessage(null);

    try {
      if (mode === 'signup') {
        const cred = await createUserWithEmailAndPassword(
          auth,
          trimmedEmail,
          password
        );
        const fullName = `${firstName.trim()} ${lastName.trim()}`.trim();
        await updateProfile(cred.user, { displayName: fullName });
        sendEmailVerification(cred.user).catch(() => {
          // Verification email is non-blocking
        });
        setIsSubmitted(true);
        setStatusMessage({
          type: 'success',
          text: `Welcome to Research AI, ${firstName.trim()}. Redirecting to your workspace...`,
        });
        await establishSessionAndRedirect(cred.user, {
          firstName: firstName.trim(),
          lastName: lastName.trim(),
        });
      } else {
        const cred = await signInWithEmailAndPassword(
          auth,
          trimmedEmail,
          password
        );
        setIsSubmitted(true);
        setStatusMessage({
          type: 'success',
          text: 'Signed in successfully. Redirecting to your workspace...',
        });
        await establishSessionAndRedirect(cred.user);
      }
    } catch (err) {
      redirectStartedRef.current = false;
      setIsSubmitted(false);
      setStatusMessage({
        type: 'error',
        text: formatFirebaseAuthError(err),
      });
    } finally {
      isSubmittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  const handleSocialClick = async (providerName: 'Google' | 'Github') => {
    if (isSubmittingRef.current) return;
    isSubmittingRef.current = true;
    setIsSubmitting(true);
    setStatusMessage(null);

    try {
      const provider =
        providerName === 'Google' ? googleProvider : githubProvider;
      const cred = await signInWithPopup(auth, provider);
      setIsSubmitted(true);
      setStatusMessage({
        type: 'success',
        text: `Signed in with ${providerName}. Redirecting to your workspace...`,
      });
      await establishSessionAndRedirect(cred.user);
    } catch (err) {
      redirectStartedRef.current = false;
      setIsSubmitted(false);
      setStatusMessage({
        type: 'error',
        text: formatFirebaseAuthError(err),
      });
    } finally {
      isSubmittingRef.current = false;
      setIsSubmitting(false);
    }
  };

  const switchMode = (nextMode: AuthMode) => {
    setMode(nextMode);
    setStatusMessage(null);
    setIsSubmitted(false);
    const params = new URLSearchParams(window.location.search);
    params.set('mode', nextMode);
    window.history.replaceState({}, '', `?${params.toString()}`);
  };

  const handleLoginClick = (e: React.MouseEvent<HTMLButtonElement>) => {
    e.preventDefault();
    switchMode(mode === 'signup' ? 'signin' : 'signup');
  };

  return (
    <main className="flex min-h-screen w-full bg-black selection:bg-white/30 p-2 transition-all duration-500 lg:h-screen lg:overflow-hidden lg:p-4">
      {/* Left Column (Hero & Background Video) */}
      <section className="hidden lg:flex w-[52%] relative flex-col items-center justify-end pb-32 px-12 rounded-3xl overflow-hidden shadow-2xl h-full">
        <video
          className="absolute inset-0 w-full h-full object-cover"
          autoPlay
          muted
          loop
          playsInline
        >
          <source
            src="https://d8j0ntlcm91z4.cloudfront.net/user_38xzZboKViGWJOttwIXH07lWA1P/hf_20260506_081238_406ed0e3-5d83-436e-a512-0bbff7ec5b95.mp4"
            type="video/mp4"
          />
        </video>

        <motion.div
          className="z-10 w-full max-w-xs space-y-8 text-center"
          variants={containerVariants}
          initial="hidden"
          animate="visible"
        >
          {/* Brand/Logo */}
          <motion.div
            variants={itemVariants}
            className="flex items-center justify-center gap-2.5"
          >
            <a
              href={getLandingBaseUrl()}
              className="flex items-center justify-center gap-2.5 hover:opacity-85 transition-opacity"
            >
              <Circle className="w-5 h-5 fill-white text-white" />
              <span className="text-xl font-semibold tracking-tight">Research AI</span>
            </a>
          </motion.div>

          {/* Heading Block */}
          <motion.div variants={itemVariants} className="space-y-3">
            <h1 className="text-4xl font-medium tracking-tight whitespace-nowrap">
              {mode === 'signup'
                ? 'Join Research AI'
                : mode === 'reset'
                  ? 'Reset Password'
                  : 'Welcome back'}
            </h1>
            <p className="text-white/60 text-sm leading-relaxed px-4">
              Your research workspace, sources and insights — all in one place.
            </p>
          </motion.div>

          {/* Steps */}
          <motion.div variants={itemVariants} className="space-y-3 text-left">
            <StepItem
              number={1}
              text={
                mode === 'signup'
                  ? 'Create your account'
                  : mode === 'reset'
                    ? 'Recover account access'
                    : 'Enter your credentials'
              }
              active
            />
            <StepItem number={2} text="Access your research space" />
            <StepItem number={3} text="Explore and organise research" />
          </motion.div>
        </motion.div>
      </section>

      {/* Right Column (Sign Up / Sign In Form) */}
      <section className="flex-1 flex flex-col items-center justify-center py-12 lg:py-6 px-4 sm:px-12 lg:px-16 xl:px-24 overflow-y-auto lg:overflow-hidden">
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.8, ease: 'easeOut' }}
          className="w-full max-w-xl space-y-8 lg:space-y-6 sm:space-y-10"
        >
          {/* Mobile Brand Mark */}
          <div className="flex lg:hidden items-center gap-2.5 mb-2">
            <a
              href={getLandingBaseUrl()}
              className="flex items-center gap-2.5 hover:opacity-85 transition-opacity"
            >
              <Circle className="w-4 h-4 fill-white text-white" />
              <span className="text-lg font-semibold tracking-tight">Research AI</span>
            </a>
          </div>

          {/* Header */}
          <div className="space-y-2 text-center lg:text-left">
            <h2 className="text-3xl font-medium tracking-tight">
              {mode === 'signup'
                ? 'Create Your Research AI Account'
                : mode === 'reset'
                  ? 'Reset Your Password'
                  : 'Sign In to Research AI'}
            </h2>
            <p className="text-white/40 text-sm">
              {mode === 'signup'
                ? 'Create an account to begin your research journey.'
                : mode === 'reset'
                  ? 'Enter your email address and we will send you a password reset link.'
                  : 'Enter your account details to continue to your research workspace.'}
            </p>
          </div>

          {/* Social Buttons */}
          {mode !== 'reset' && (
            <>
              <div className="grid grid-cols-2 gap-4">
                <SocialButton
                  icon={<Chrome className="w-4 h-4" />}
                  label="Google"
                  disabled={isSubmitting}
                  onClick={() => void handleSocialClick('Google')}
                />
                <SocialButton
                  icon={<Github className="w-4 h-4" />}
                  label="Github"
                  disabled={isSubmitting}
                  onClick={() => void handleSocialClick('Github')}
                />
              </div>

              {/* Divider */}
              <div className="relative flex items-center justify-center">
                <div className="w-full border-t border-white/10" />
                <span className="absolute bg-black px-4 text-xs font-medium text-white/40 uppercase tracking-widest">
                  Or
                </span>
              </div>
            </>
          )}

          {/* Form */}
          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4" noValidate>
            {mode === 'signup' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <InputGroup
                  label="First Name"
                  placeholder="Elena"
                  type="text"
                  value={firstName}
                  onChange={(e) => setFirstName(e.target.value)}
                  autoComplete="given-name"
                />
                <InputGroup
                  label="Last Name"
                  placeholder="Vance"
                  type="text"
                  value={lastName}
                  onChange={(e) => setLastName(e.target.value)}
                  autoComplete="family-name"
                />
              </div>
            )}

            <InputGroup
              label="Email"
              placeholder="you@example.com"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              autoComplete="email"
            />

            {mode !== 'reset' && (
              <div className="space-y-1.5">
                <InputGroup
                  label="Password"
                  placeholder="Enter your password"
                  type={showPassword ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  autoComplete={mode === 'signup' ? 'new-password' : 'current-password'}
                  rightElement={
                    <button
                      type="button"
                      onClick={() => setShowPassword((prev) => !prev)}
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                      className="absolute right-3.5 top-1/2 -translate-y-1/2 text-white/40 hover:text-white transition-colors cursor-pointer p-1"
                    >
                      {showPassword ? (
                        <EyeOff className="w-4 h-4" />
                      ) : (
                        <Eye className="w-4 h-4" />
                      )}
                    </button>
                  }
                />
                <div className="flex items-center justify-between gap-2">
                  <p className="text-xs text-white/40">
                    {mode === 'signup'
                      ? 'Use at least 8 characters.'
                      : 'Enter your account password.'}
                  </p>
                  {mode === 'signin' && (
                    <button
                      type="button"
                      onClick={() => switchMode('reset')}
                      className="text-xs text-white/60 hover:text-white underline-offset-4 hover:underline transition-colors cursor-pointer"
                    >
                      Forgot password?
                    </button>
                  )}
                </div>
              </div>
            )}

            {statusMessage && (
              <div
                role="status"
                className={`flex items-center gap-2 rounded-xl px-4 py-3 text-xs font-medium ${
                  statusMessage.type === 'success'
                    ? 'bg-white/10 text-white'
                    : 'bg-red-500/10 text-red-300 border border-red-500/20'
                }`}
              >
                {statusMessage.type === 'success' && (
                  <Check className="w-3.5 h-3.5 shrink-0" />
                )}
                <span>{statusMessage.text}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={isSubmitting}
              className="w-full h-14 bg-white text-black font-semibold rounded-xl hover:bg-white/90 active:scale-[0.98] mt-4 transition-all cursor-pointer flex items-center justify-center disabled:opacity-60 disabled:cursor-not-allowed"
            >
              {isSubmitting
                ? 'Please wait...'
                : isSubmitted
                  ? mode === 'signup'
                    ? 'Account Created'
                    : mode === 'reset'
                      ? 'Reset Email Sent'
                      : 'Signed In'
                  : mode === 'signup'
                    ? 'Create Account'
                    : mode === 'reset'
                      ? 'Send Reset Link'
                      : 'Sign In'}
            </button>
          </form>

          {/* Footer Link */}
          <p className="text-center text-sm text-white/40">
            {mode === 'reset' ? (
              <>
                Remembered your password?{' '}
                <button
                  type="button"
                  onClick={() => switchMode('signin')}
                  className="text-white font-medium hover:underline underline-offset-4 cursor-pointer"
                >
                  Back to sign in
                </button>
              </>
            ) : (
              <>
                {mode === 'signup'
                  ? 'Already have an account?'
                  : 'New to Research AI?'}{' '}
                <button
                  type="button"
                  onClick={handleLoginClick}
                  className="text-white font-medium hover:underline underline-offset-4 cursor-pointer"
                >
                  {mode === 'signup' ? 'Sign in' : 'Create an account'}
                </button>
              </>
            )}
          </p>
        </motion.div>
      </section>
    </main>
  );
}

interface StepItemProps {
  number: number;
  text: string;
  active?: boolean;
}

function StepItem({ number, text, active = false }: StepItemProps) {
  return (
    <div
      className={`flex items-center gap-3.5 px-4 py-3.5 rounded-2xl text-sm font-medium transition-colors ${
        active
          ? 'bg-white text-black border border-white'
          : 'bg-brand-gray text-white border-none'
      }`}
    >
      <span
        className={`flex items-center justify-center w-6 h-6 rounded-full text-xs font-semibold shrink-0 ${
          active ? 'bg-black text-white' : 'bg-white/10 text-white/40'
        }`}
      >
        {number}
      </span>
      <span className="truncate">{text}</span>
    </div>
  );
}

interface SocialButtonProps {
  icon: React.ReactNode;
  label: string;
  disabled?: boolean;
  onClick?: () => void;
}

function SocialButton({ icon, label, disabled, onClick }: SocialButtonProps) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={onClick}
      className="flex items-center justify-center gap-2.5 h-12 px-4 bg-black border border-white/10 rounded-xl hover:bg-white/5 active:scale-[0.98] text-sm font-medium text-white transition-all cursor-pointer whitespace-nowrap disabled:opacity-60 disabled:cursor-not-allowed"
    >
      {icon}
      <span>{label}</span>
    </button>
  );
}

interface InputGroupProps {
  label: string;
  placeholder: string;
  type: string;
  value?: string;
  onChange?: (e: React.ChangeEvent<HTMLInputElement>) => void;
  autoComplete?: string;
  rightElement?: React.ReactNode;
}

function InputGroup({
  label,
  placeholder,
  type,
  value,
  onChange,
  autoComplete,
  rightElement,
}: InputGroupProps) {
  const inputId = label.toLowerCase().replace(/\s+/g, '-');

  return (
    <div className="space-y-2">
      <label
        htmlFor={inputId}
        className="block text-sm font-medium text-white"
      >
        {label}
      </label>
      <div className="relative">
        <input
          id={inputId}
          type={type}
          value={value}
          onChange={onChange}
          placeholder={placeholder}
          autoComplete={autoComplete}
          className={`w-full bg-brand-gray border-none rounded-xl h-11 px-4 text-sm text-white placeholder:text-white/20 focus:outline-none focus:ring-2 focus:ring-white/20 transition-shadow ${
            rightElement ? 'pr-11' : ''
          }`}
        />
        {rightElement}
      </div>
    </div>
  );
}
