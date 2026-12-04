import { useState, useEffect, type FormEvent } from 'react';
import { X, CheckCircle2, Star } from 'lucide-react';
import type { ModalType } from './Navbar';

interface ActionModalProps {
  activeModal: ModalType;
  contextLabel?: string;
  onClose: () => void;
  onSwitchModal: (modal: ModalType) => void;
}

const VERIFIED_REVIEWS = [
  {
    name: 'Explore',
    role: 'Start with a research question',
    quote:
      'Ask the assistant to explain a topic, explore an idea, or help you find a direction for your research.',
    metric: 'AI research chat',
  },
  {
    name: 'Analyse',
    role: 'Work with your documents',
    quote:
      'Bring your PDFs and documents into your workflow to review their contents and identify important information.',
    metric: 'Document analysis',
  },
  {
    name: 'Organise',
    role: 'Turn information into useful outputs',
    quote:
      'Create summaries, keep track of useful sources, and prepare structured research material.',
    metric: 'Research organisation',
  },
];

export default function ActionModal({
  activeModal,
  contextLabel,
  onClose,
  onSwitchModal,
}: ActionModalProps) {
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [destination, setDestination] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [submitted, setSubmitted] = useState(false);

  useEffect(() => {
    setError('');
    setSubmitted(false);
    setEmail('');
    setName('');
    setDestination('');
    setMessage('');
  }, [activeModal, contextLabel]);

  useEffect(() => {
    if (!activeModal) return;
    function handleKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        onClose();
      }
    }
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [activeModal, onClose]);

  if (!activeModal) return null;

  const isValidEmail = (val: string) =>
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(val.trim());

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!isValidEmail(email)) {
      setError('Please enter a valid email address.');
      return;
    }
    if ((activeModal === 'demo' || activeModal === 'contact') && !name.trim()) {
      setError('Please enter your full name.');
      return;
    }
    setError('');
    setSubmitted(true);
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/70 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="relative w-full max-w-lg rounded-[14px] bg-[#140f24] border border-[rgba(164,132,215,0.35)] p-6 sm:p-8 text-white shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={onClose}
          aria-label="Close modal"
          className="absolute right-4 top-4 inline-flex items-center justify-center w-9 h-9 rounded-lg text-white/70 hover:text-white hover:bg-white/10 transition-colors cursor-pointer"
        >
          <X className="w-5 h-5" aria-hidden="true" />
        </button>

        {activeModal === 'reviews' && (
          <div>
            <h2 className="font-serif-display text-3xl sm:text-4xl text-white">
              A simpler way to approach research
            </h2>
            <p className="mt-2 font-inter text-sm text-white/70">
              Explore the core steps of your research workflow.
            </p>
            <div className="mt-6 flex flex-col gap-4">
              {VERIFIED_REVIEWS.map((review) => (
                <div
                  key={review.name}
                  className="rounded-[10px] bg-white/5 border border-white/10 p-4"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1 text-[#a484d7]">
                      {[...Array(5)].map((_, i) => (
                        <Star
                          key={i}
                          className="w-3.5 h-3.5 fill-current"
                          aria-hidden="true"
                        />
                      ))}
                    </div>
                    <span className="font-manrope text-xs font-medium text-white/60 tabular-nums">
                      {review.metric}
                    </span>
                  </div>
                  <p className="mt-2.5 font-inter text-sm text-white/85 leading-relaxed">
                    &ldquo;{review.quote}&rdquo;
                  </p>
                  <div className="mt-3 font-manrope text-xs text-white/60">
                    <span className="font-semibold text-white">{review.name}</span>
                    <span aria-hidden="true"> · </span>
                    <span>{review.role}</span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {activeModal === 'release' && (
          <div>
            <div className="inline-flex items-center gap-2 rounded-[8px] bg-[#7b39fc]/20 border border-[#7b39fc]/50 px-2.5 py-1 text-xs font-cabin font-medium text-[#d4bdff]">
              Research AI
            </div>
            <h2 className="mt-4 font-serif-display text-3xl sm:text-4xl text-white">
              Research, analyse and organise in one place
            </h2>
            <ul className="mt-5 space-y-3 font-inter text-sm text-white/75">
              <li className="border-b border-white/10 pb-3">
                <strong className="text-white font-medium">
                  Ask your research question:
                </strong>{' '}
                Explore a topic and get help understanding the information that matters.
              </li>
              <li className="border-b border-white/10 pb-3">
                <strong className="text-white font-medium">
                  Analyse your documents:
                </strong>{' '}
                Upload research papers or PDFs and examine their contents.
              </li>
              <li>
                <strong className="text-white font-medium">
                  Create useful outputs:
                </strong>{' '}
                Generate summaries and organise sources for your work.
              </li>
            </ul>
            <div className="mt-6 flex justify-end gap-3">
              <button
                type="button"
                onClick={() => onSwitchModal('get-started')}
                className="bg-[#7b39fc] hover:bg-[#8d52ff] rounded-[8px] font-cabin font-medium text-sm text-white px-5 py-2.5 transition-colors cursor-pointer"
              >
                Explore Research AI
              </button>
            </div>
          </div>
        )}

        {(activeModal === 'signin' ||
          activeModal === 'get-started' ||
          activeModal === 'demo' ||
          activeModal === 'contact') && (
          <div>
            {submitted ? (
              <div className="py-6 text-center">
                <CheckCircle2
                  className="w-12 h-12 text-[#9b6bff] mx-auto"
                  aria-hidden="true"
                />
                <h2 className="mt-4 font-serif-display text-3xl text-white">
                  {activeModal === 'signin'
                    ? 'Check your inbox'
                    : activeModal === 'demo'
                      ? 'Request received'
                      : activeModal === 'contact'
                        ? 'Message received'
                        : 'Your workspace is ready'}
                </h2>
                <p className="mt-2 font-inter text-sm text-white/70 max-w-sm mx-auto">
                  {activeModal === 'signin'
                    ? `We sent a secure sign-in link to ${email}.`
                    : activeModal === 'demo'
                      ? `Thank you! We have received your request from ${email} within 1 business hour.`
                      : activeModal === 'contact'
                        ? `Thank you, ${name}. A specialist will reply to ${email} shortly.`
                        : `Welcome aboard! Your Research AI getting-started request has been received for ${email}.`}
                </p>
                <button
                  type="button"
                  onClick={onClose}
                  className="mt-6 bg-[#7b39fc] hover:bg-[#8d52ff] rounded-[8px] font-cabin font-medium text-sm text-white px-6 py-2.5 transition-colors cursor-pointer"
                >
                  Done
                </button>
              </div>
            ) : (
              <form onSubmit={handleSubmit} noValidate>
                <h2 className="font-serif-display text-3xl sm:text-4xl text-white">
                  {activeModal === 'signin' && 'Sign in to Research AI'}
                  {activeModal === 'get-started' && 'Start your research journey'}
                  {activeModal === 'demo' &&
                    (contextLabel
                      ? `Explore:  ${contextLabel}`
                      : 'Explore Research AI')}
                  {activeModal === 'contact' && 'Contact the Research AI team'}
                </h2>
                <p className="mt-1.5 font-inter text-sm text-white/70">
                  {activeModal === 'signin' &&
                    'Access your research workspace and saved materials.'}
                  {activeModal === 'get-started' &&
                    'Get started with your AI-powered research workspace.'}
                  {activeModal === 'demo' &&
                    'Tell us what you would like to explore with Research AI.'}
                  {activeModal === 'contact' &&
                    'Questions, feedback or suggestions? Send us a message.'}
                </p>

                <div className="mt-5 space-y-4">
                  {(activeModal === 'demo' || activeModal === 'contact') && (
                    <div>
                      <label
                        htmlFor="modal-name"
                        className="block font-manrope text-xs font-medium text-white/80 mb-1.5"
                      >
                        Full Name
                      </label>
                      <input
                        id="modal-name"
                        type="text"
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        placeholder="Alex Morgan"
                        className="w-full rounded-[8px] bg-white/5 border border-white/15 px-3.5 py-2.5 font-inter text-sm text-white placeholder:text-white/40 focus:outline-none focus:border-[#7b39fc]"
                      />
                    </div>
                  )}

                  <div>
                    <label
                      htmlFor="modal-email"
                      className="block font-manrope text-xs font-medium text-white/80 mb-1.5"
                    >
                      Email Address
                    </label>
                    <input
                      id="modal-email"
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="you@company.com"
                      className="w-full rounded-[8px] bg-white/5 border border-white/15 px-3.5 py-2.5 font-inter text-sm text-white placeholder:text-white/40 focus:outline-none focus:border-[#7b39fc]"
                    />
                  </div>

                  {activeModal === 'get-started' && (
                    <div>
                      <label
                        htmlFor="modal-destination"
                        className="block font-manrope text-xs font-medium text-white/80 mb-1.5"
                      >
                        Research Interest (Optional)
                      </label>
                      <input
                        id="modal-destination"
                        type="text"
                        value={destination}
                        onChange={(e) => setDestination(e.target.value)}
                        placeholder="e.g. science, technology, business..."
                        className="w-full rounded-[8px] bg-white/5 border border-white/15 px-3.5 py-2.5 font-inter text-sm text-white placeholder:text-white/40 focus:outline-none focus:border-[#7b39fc]"
                      />
                    </div>
                  )}

                  {activeModal === 'contact' && (
                    <div>
                      <label
                        htmlFor="modal-message"
                        className="block font-manrope text-xs font-medium text-white/80 mb-1.5"
                      >
                        How can we help?
                      </label>
                      <textarea
                        id="modal-message"
                        rows={3}
                        value={message}
                        onChange={(e) => setMessage(e.target.value)}
                        placeholder="Tell us about your research needs or feedback..."
                        className="w-full rounded-[8px] bg-white/5 border border-white/15 px-3.5 py-2.5 font-inter text-sm text-white placeholder:text-white/40 focus:outline-none focus:border-[#7b39fc] resize-none"
                      />
                    </div>
                  )}

                  {error && (
                    <p
                      role="alert"
                      className="font-inter text-xs text-rose-300"
                    >
                      {error}
                    </p>
                  )}
                </div>

                <div className="mt-6 flex items-center justify-between gap-3">
                  {activeModal === 'signin' ? (
                    <button
                      type="button"
                      onClick={() => onSwitchModal('get-started')}
                      className="font-manrope text-xs text-white/65 hover:text-white transition-colors cursor-pointer"
                    >
                      New here? Create an account
                    </button>
                  ) : (
                    <span className="font-inter text-xs text-white/50">
                      AI-assisted research · Organised insights
                    </span>
                  )}

                  <button
                    type="submit"
                    className="bg-[#7b39fc] hover:bg-[#8d52ff] rounded-[8px] font-cabin font-medium text-sm text-white px-5 py-2.5 transition-colors whitespace-nowrap cursor-pointer"
                  >
                    {activeModal === 'signin' && 'Continue'}
                    {activeModal === 'get-started' && 'Get Started'}
                    {activeModal === 'demo' && 'Send Request'}
                    {activeModal === 'contact' && 'Send Message'}
                  </button>
                </div>
              </form>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
