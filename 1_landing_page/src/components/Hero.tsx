
import type { ModalType } from './Navbar';

interface HeroProps {
  onOpenModal: (modal: ModalType, contextLabel?: string) => void;
}

export default function Hero({ onOpenModal }: HeroProps) {
  return (
    <main className="relative z-10 mt-32 flex flex-col items-center text-center px-6 pb-20">
      {/* Tagline Pill */}
      <button
        type="button"
        onClick={() => onOpenModal('release')}
        className="inline-flex items-center gap-2.5 h-[38px] pl-[6px] pr-[14px] rounded-[10px] bg-[rgba(85,80,110,0.4)] backdrop-blur-md border border-[rgba(164,132,215,0.5)] font-cabin font-medium text-[14px] text-white hover:bg-[rgba(98,92,126,0.5)] transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7b39fc]"
      >
        <span className="inline-flex items-center justify-center bg-[#7b39fc] rounded-[6px] px-2.5 py-0.5 text-[13px] font-cabin font-medium text-white leading-tight whitespace-nowrap">
          New
        </span>
        <span className="whitespace-nowrap">Meet Your AI Research Assistant</span>
      </button>

      {/* Headline */}
      <h1 className="mt-7 max-w-[920px] font-serif-display font-normal text-white text-5xl sm:text-7xl lg:text-[96px] leading-[1.1] tracking-[-0.01em] [text-wrap:balance]">
        Research smarter, discover{' '}
        <em className="italic mx-[0.06em] pr-[0.04em]">deeper</em> and uncover insights
      </h1>

      {/* Subtext */}
      <p className="mt-6 max-w-[662px] font-inter font-normal text-[18px] leading-[1.6] text-white/70">
        Explore information, analyse documents, summarise research and
        discover valuable insights with your intelligent AI research assistant.
      </p>

      {/* Call to Action Buttons */}
      <div className="mt-9 flex flex-col sm:flex-row items-center justify-center gap-3.5 w-full sm:w-auto">
        <button
          type="button"
          onClick={() => onOpenModal('demo')}
          className="w-full sm:w-auto bg-[#7b39fc] hover:bg-[#8d52ff] rounded-[10px] font-cabin font-medium text-[16px] text-white px-7 py-3.5 transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
        >
          Explore Features
        </button>

        <button
          type="button"
          onClick={() => onOpenModal('get-started')}
          className="w-full sm:w-auto bg-[#2b2344] hover:bg-[#3a305b] rounded-[10px] font-cabin font-medium text-[16px] text-[#f6f7f9] px-7 py-3.5 transition-colors duration-150 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#7b39fc]"
        >
          Start Researching
        </button>
      </div>
    </main>
  );
}
