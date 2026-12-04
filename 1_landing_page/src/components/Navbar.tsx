import { useState, useEffect, useRef } from 'react';
import { ChevronDown, Menu, X } from 'lucide-react';

export type ModalType =
  | 'signin'
  | 'get-started'
  | 'demo'
  | 'reviews'
  | 'contact'
  | 'release'
  | null;

interface NavbarProps {
  onOpenModal: (modal: ModalType, contextLabel?: string) => void;
}

const SERVICE_ITEMS = [
  {
    title: 'AI Research Chat',
    description: 'Ask questions, explore topics and get help understanding complex information.',
  },
  {
    title: 'Web Research',
    description: 'Explore relevant online information and organise useful sources.',
  },
  {
    title: 'PDF & Document Analysis',
    description: 'Upload documents and ask questions about their contents.',
  },
  {
    title: 'Smart Summarisation',
    description: 'Turn lengthy articles and research papers into clear summaries.',
  },
];

function BrandLogo() {
  return (
    <svg
      width="28"
      height="26"
      viewBox="0 0 28 26"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className="shrink-0"
    >
      <path
        fillRule="evenodd"
        clipRule="evenodd"
        d="M1.04356 6.35771L13.6437 0.666504L26.2438 6.35771V18.9265L13.6437 24.6177L1.04356 18.9265V6.35771ZM13.6437 4.7824L5.04356 8.6668V16.6174L13.6437 20.5018L22.2438 16.6174V8.6668L13.6437 4.7824ZM13.6437 8.45L18.2438 10.5278V14.7564L13.6437 16.8342L9.04356 14.7564V10.5278L13.6437 8.45Z"
        fill="white"
      />
    </svg>
  );
}

export default function Navbar({ onOpenModal }: NavbarProps) {
  const [servicesOpen, setServicesOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [mobileServicesOpen, setMobileServicesOpen] = useState(false);
  const dropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (
        dropdownRef.current &&
        !dropdownRef.current.contains(event.target as Node)
      ) {
        setServicesOpen(false);
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setServicesOpen(false);
        setMobileMenuOpen(false);
      }
    }

    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  useEffect(() => {
    if (mobileMenuOpen) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = '';
    }
    return () => {
      document.body.style.overflow = '';
    };
  }, [mobileMenuOpen]);

  const handleHomeClick = () => {
    setServicesOpen(false);
    setMobileMenuOpen(false);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  return (
    <>
      <header className="relative z-20 w-full bg-transparent px-6 lg:px-[120px] py-[16px]">
        <div className="flex items-center justify-between gap-8">
          {/* Left: Logo + Center-Left Desktop Navigation */}
          <div className="flex items-center gap-12">
            <a
              href="#home"
              onClick={(e) => {
                e.preventDefault();
                handleHomeClick();
              }}
              aria-label="Research AI Home"
              className="inline-flex items-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7b39fc] rounded-md"
            >
              <BrandLogo />
            </a>

            <nav
              aria-label="Primary navigation"
              className="hidden md:flex items-center gap-7 font-manrope font-medium text-[14px] text-white"
            >
              <a
                href="#home"
                onClick={(e) => {
                  e.preventDefault();
                  handleHomeClick();
                }}
                className="hover:opacity-80 transition-opacity duration-150 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7b39fc] rounded"
              >
                Home
              </a>

              <div className="relative" ref={dropdownRef}>
                <button
                  type="button"
                  onClick={() => setServicesOpen((prev) => !prev)}
                  aria-expanded={servicesOpen}
                  aria-haspopup="true"
                  className="inline-flex items-center gap-1.5 hover:opacity-80 transition-opacity duration-150 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7b39fc] rounded"
                >
                  <span>Features</span>
                  <ChevronDown
                    className={`w-4 h-4 transition-transform duration-150 ${
                      servicesOpen ? 'rotate-180' : ''
                    }`}
                    aria-hidden="true"
                  />
                </button>

                {servicesOpen && (
                  <div
                    role="menu"
                    className="absolute left-0 top-full mt-3 w-72 rounded-[10px] bg-[#161124]/95 backdrop-blur-xl border border-[rgba(164,132,215,0.3)] p-2 shadow-2xl"
                  >
                    {SERVICE_ITEMS.map((item) => (
                      <button
                        key={item.title}
                        type="button"
                        role="menuitem"
                        onClick={() => {
                          setServicesOpen(false);
                          onOpenModal('demo', item.title);
                        }}
                        className="w-full text-left rounded-[8px] px-3 py-2.5 hover:bg-white/10 transition-colors duration-150 cursor-pointer"
                      >
                        <div className="font-manrope font-semibold text-[13px] text-white">
                          {item.title}
                        </div>
                        <div className="font-inter text-[12px] text-white/65 mt-0.5 leading-snug">
                          {item.description}
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={() => {
                  setServicesOpen(false);
                  onOpenModal('reviews');
                }}
                className="hover:opacity-80 transition-opacity duration-150 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7b39fc] rounded"
              >
                How It Works
              </button>

              <button
                type="button"
                onClick={() => {
                  setServicesOpen(false);
                  onOpenModal('contact');
                }}
                className="hover:opacity-80 transition-opacity duration-150 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7b39fc] rounded"
              >
                Contact us
              </button>
            </nav>
          </div>

          {/* Right: Desktop Action Buttons */}
          <div className="hidden md:flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={() => onOpenModal('signin')}
              className="bg-white border border-[#d4d4d4] rounded-[8px] text-[#171717] font-manrope font-semibold text-[14px] px-4 py-2 hover:bg-neutral-100 transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7b39fc]"
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => onOpenModal('get-started')}
              className="bg-[#7b39fc] rounded-[8px] text-[#fafafa] font-manrope font-semibold text-[14px] px-4 py-2 shadow-[0_4px_14px_rgba(123,57,252,0.35)] hover:bg-[#8c52ff] transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
            >
              Get Started
            </button>
          </div>

          {/* Mobile: Hamburger Menu Button */}
          <button
            type="button"
            onClick={() => setMobileMenuOpen(true)}
            aria-label="Open navigation menu"
            aria-expanded={mobileMenuOpen}
            className="md:hidden inline-flex items-center justify-center w-11 h-11 -mr-2 text-white hover:opacity-80 transition-opacity cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7b39fc] rounded-lg"
          >
            <Menu className="w-6 h-6" aria-hidden="true" />
          </button>
        </div>
      </header>

      {/* Mobile Full-Screen Black Overlay Menu */}
      {mobileMenuOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Mobile navigation"
          className="fixed inset-0 z-50 bg-black flex flex-col justify-between px-6 py-[16px] md:hidden overflow-y-auto"
        >
          <div>
            <div className="flex items-center justify-between">
              <a
                href="#home"
                onClick={(e) => {
                  e.preventDefault();
                  handleHomeClick();
                }}
                aria-label="Research AI Home"
              >
                <BrandLogo />
              </a>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                aria-label="Close navigation menu"
                className="inline-flex items-center justify-center w-11 h-11 -mr-2 text-white hover:opacity-80 transition-opacity cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7b39fc] rounded-lg"
              >
                <X className="w-6 h-6" aria-hidden="true" />
              </button>
            </div>

            <nav className="mt-10 flex flex-col gap-5 font-manrope font-medium text-[18px] text-white">
              <a
                href="#home"
                onClick={(e) => {
                  e.preventDefault();
                  handleHomeClick();
                }}
                className="py-1 hover:opacity-80 transition-opacity"
              >
                Home
              </a>

              <div>
                <button
                  type="button"
                  onClick={() => setMobileServicesOpen((prev) => !prev)}
                  className="w-full flex items-center justify-between py-1 hover:opacity-80 transition-opacity cursor-pointer"
                  aria-expanded={mobileServicesOpen}
                >
                  <span>Features</span>
                  <ChevronDown
                    className={`w-5 h-5 transition-transform duration-150 ${
                      mobileServicesOpen ? 'rotate-180' : ''
                    }`}
                    aria-hidden="true"
                  />
                </button>
                {mobileServicesOpen && (
                  <div className="mt-3 pl-4 flex flex-col gap-3 border-l border-white/15">
                    {SERVICE_ITEMS.map((item) => (
                      <button
                        key={item.title}
                        type="button"
                        onClick={() => {
                          setMobileMenuOpen(false);
                          onOpenModal('demo', item.title);
                        }}
                        className="text-left text-[15px] text-white/80 hover:text-white py-1 cursor-pointer"
                      >
                        {item.title}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  onOpenModal('reviews');
                }}
                className="text-left py-1 hover:opacity-80 transition-opacity cursor-pointer"
              >
                How It Works
              </button>

              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  onOpenModal('contact');
                }}
                className="text-left py-1 hover:opacity-80 transition-opacity cursor-pointer"
              >
                Contact us
              </button>
            </nav>
          </div>

          <div className="flex flex-col gap-3 pt-8 pb-4">
            <button
              type="button"
              onClick={() => {
                setMobileMenuOpen(false);
                onOpenModal('signin');
              }}
              className="w-full bg-white border border-[#d4d4d4] rounded-[8px] text-[#171717] font-manrope font-semibold text-[14px] py-3 hover:bg-neutral-100 transition-colors cursor-pointer"
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => {
                setMobileMenuOpen(false);
                onOpenModal('get-started');
              }}
              className="w-full bg-[#7b39fc] rounded-[8px] text-[#fafafa] font-manrope font-semibold text-[14px] py-3 shadow-[0_4px_14px_rgba(123,57,252,0.35)] hover:bg-[#8c52ff] transition-colors cursor-pointer"
            >
              Get Started
            </button>
          </div>
        </div>
      )}
    </>
  );
}
