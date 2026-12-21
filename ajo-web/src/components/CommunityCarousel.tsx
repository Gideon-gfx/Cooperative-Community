import { useEffect, useRef, useState, type MouseEvent, type PointerEvent } from 'react';
import { ArrowRight, ChevronLeft, ChevronRight, Pause, Play } from 'lucide-react';

const slides = [
  {
    category: 'GROUP SAVINGS',
    title: 'Steady progress starts with a shared plan.',
    description: 'Bring contributions, turns and receipts together so everyone can follow the journey.',
    href: '#feature-savings',
    image: '/images/community/savings.jpg',
    imageAlt: 'A young plant growing among coins',
  },
  {
    category: 'FOOD POOLS',
    title: 'Make everyday buying work better together.',
    description: 'Plan shared food purchases and keep orders, contributions and collection details clear.',
    href: '#feature-food-pools',
    image: '/images/community/food.jpg',
    imageAlt: 'Fresh vegetables arranged at a market',
  },
  {
    category: 'COMMUNITY SUPPORT',
    title: 'Show up for one another, as a community.',
    description: 'Keep support for a person, event or shared need connected to a visible group record.',
    href: '#feature-community-support',
    image: '/images/community/community.jpg?v=2',
    imageAlt: 'Friends standing together outdoors',
  },
  {
    category: 'LEARNING TOGETHER',
    title: 'Build skills with clear expectations.',
    description: 'Put an apprenticeship plan in writing and follow the people, terms and milestones together.',
    href: '#feature-apprenticeship',
    image: '/images/community/apprenticeship.jpg?v=2',
    imageAlt: 'A small group collaborating around laptops',
  },
];

export default function CommunityCarousel() {
  const [activeIndex, setActiveIndex] = useState(0);
  const [paused, setPaused] = useState(false);
  const [hovered, setHovered] = useState(false);
  const [focused, setFocused] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [reducedMotion, setReducedMotion] = useState(false);
  const pointerStart = useRef<{ id: number; x: number; y: number } | null>(null);
  const suppressClick = useRef(false);

  useEffect(() => {
    const preference = window.matchMedia('(prefers-reduced-motion: reduce)');
    const updatePreference = () => setReducedMotion(preference.matches);
    updatePreference();
    preference.addEventListener('change', updatePreference);
    return () => preference.removeEventListener('change', updatePreference);
  }, []);

  useEffect(() => {
    if (paused || hovered || focused || dragging || reducedMotion) return;
    const timer = window.setInterval(() => {
      setActiveIndex((index) => (index + 1) % slides.length);
    }, 6000);
    return () => window.clearInterval(timer);
  }, [paused, hovered, focused, dragging, reducedMotion]);

  const selectSlide = (index: number) => {
    setActiveIndex((index + slides.length) % slides.length);
  };

  const beginPointerGesture = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || (event.target instanceof Element && event.target.closest('button'))) return;
    pointerStart.current = { id: event.pointerId, x: event.clientX, y: event.clientY };
    setDragging(true);
  };

  const finishPointerGesture = (event: PointerEvent<HTMLDivElement>) => {
    const start = pointerStart.current;
    if (!start || start.id !== event.pointerId) return;
    pointerStart.current = null;
    setDragging(false);

    const deltaX = event.clientX - start.x;
    const deltaY = event.clientY - start.y;
    if (Math.abs(deltaX) < 48 || Math.abs(deltaX) <= Math.abs(deltaY)) return;

    suppressClick.current = true;
    setActiveIndex((index) => (index + (deltaX < 0 ? 1 : -1) + slides.length) % slides.length);
    window.setTimeout(() => { suppressClick.current = false; }, 0);
  };

  const cancelPointerGesture = () => {
    pointerStart.current = null;
    setDragging(false);
  };

  const preventSwipeClick = (event: MouseEvent<HTMLDivElement>) => {
    if (!suppressClick.current) return;
    event.preventDefault();
    event.stopPropagation();
    suppressClick.current = false;
  };

  return (
    <section id="community-carousel" className="bg-card px-5 py-16 sm:px-8 sm:py-20 lg:px-12">
      <div className="mx-auto w-full max-w-7xl">
        <div className="mx-auto max-w-3xl text-center">
          <p className="text-sm font-bold uppercase tracking-[0.18em] text-primary">Made for communities</p>
          <h2 className="mt-4 text-3xl font-extrabold tracking-tight text-cocoa sm:text-5xl">
            Good things grow when we do them together.
          </h2>
        </div>

        <div
          className="relative mt-10 h-[420px] overflow-hidden rounded-[2rem] bg-cocoa-night shadow-[0_24px_70px_-30px_rgba(42,23,18,0.5)] sm:h-[480px]"
          role="region"
          aria-roledescription="carousel"
          aria-label="Ways your community can grow"
          style={{ touchAction: 'pan-y' }}
          onPointerDown={beginPointerGesture}
          onPointerUp={finishPointerGesture}
          onPointerCancel={cancelPointerGesture}
          onClickCapture={preventSwipeClick}
          onMouseEnter={() => setHovered(true)}
          onMouseLeave={() => setHovered(false)}
          onFocusCapture={() => setFocused(true)}
          onBlurCapture={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setFocused(false);
          }}
        >
          {slides.map((slide, index) => {
            const isActive = index === activeIndex;
            return (
              <article
                key={slide.category}
                className={`absolute inset-0 transition-opacity duration-700 ${isActive ? 'opacity-100' : 'pointer-events-none opacity-0'}`}
                aria-hidden={!isActive}
              >
                <a
                  href={slide.href}
                  className="absolute inset-0 block"
                  aria-label={`Explore ${slide.category}: ${slide.title}`}
                  tabIndex={isActive ? 0 : -1}
                >
                  <img
                    src={slide.image}
                    alt={slide.imageAlt}
                    className="absolute inset-0 h-full w-full object-cover"
                    loading={index === 0 ? 'eager' : 'lazy'}
                  />
                  <div className="absolute inset-0 bg-gradient-to-r from-cocoa-night/90 via-cocoa-night/65 to-cocoa-night/10" />
                  <div className="relative z-10 flex h-full max-w-2xl flex-col justify-end px-6 pb-24 pt-16 sm:px-12 sm:pb-28">
                    <p className="text-xs font-extrabold tracking-[0.2em] text-gold sm:text-sm">{slide.category}</p>
                    <h3 className="mt-3 text-3xl font-extrabold leading-tight text-cream sm:text-5xl">
                      {slide.title}
                    </h3>
                    <p className="mt-4 max-w-xl text-base leading-7 text-cream/85 sm:text-lg">
                      {slide.description}
                    </p>
                    <span className="mt-5 inline-flex items-center gap-2 font-bold text-cream underline decoration-gold decoration-2 underline-offset-4">
                      Explore this feature <ArrowRight size={17} aria-hidden="true" />
                    </span>
                  </div>
                </a>
              </article>
            );
          })}

          <div className="absolute inset-x-4 bottom-4 z-20 flex items-center justify-between gap-3 sm:inset-x-8 sm:bottom-7">
            <div className="flex items-center gap-2">
              <button
                type="button"
                className="flex h-11 w-11 items-center justify-center rounded-full border border-white/40 bg-cocoa-night/70 text-white transition hover:bg-cocoa-night focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
                aria-label="Previous slide"
                onClick={() => selectSlide(activeIndex - 1)}
              >
                <ChevronLeft size={21} aria-hidden="true" />
              </button>
              <button
                type="button"
                className="flex h-11 w-11 items-center justify-center rounded-full border border-white/40 bg-cocoa-night/70 text-white transition hover:bg-cocoa-night focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
                aria-label="Next slide"
                onClick={() => selectSlide(activeIndex + 1)}
              >
                <ChevronRight size={21} aria-hidden="true" />
              </button>
              {!reducedMotion && (
                <button
                  type="button"
                  className="ml-1 flex h-11 w-11 items-center justify-center rounded-full border border-white/40 bg-cocoa-night/70 text-white transition hover:bg-cocoa-night focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white"
                  aria-label={paused ? 'Resume automatic slides' : 'Pause automatic slides'}
                  aria-pressed={paused}
                  onClick={() => setPaused((value) => !value)}
                >
                  {paused ? <Play size={17} aria-hidden="true" /> : <Pause size={17} aria-hidden="true" />}
                </button>
              )}
            </div>
            <div className="flex items-center gap-2" role="group" aria-label="Choose a slide">
              {slides.map((slide, index) => (
                <button
                  key={slide.category}
                  type="button"
                  className={`h-3 rounded-full border border-white/80 transition-all focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-white ${index === activeIndex ? 'w-8 bg-white' : 'w-3 bg-white/35 hover:bg-white/70'}`}
                  aria-label={`Go to slide ${index + 1}: ${slide.category}`}
                  aria-current={index === activeIndex ? 'true' : undefined}
                  onClick={() => selectSlide(index)}
                />
              ))}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
