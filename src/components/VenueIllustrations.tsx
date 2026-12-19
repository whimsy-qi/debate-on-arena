import type { ArenaThemeId, Side } from '../types/debate';

const VENUE_IMAGE_MAP: Record<ArenaThemeId, string> = {
  studio: '/venues/studio-bg.jpg',
  roundtable: '/venues/roundtable-bg.jpg',
  parliament: '/venues/parliament-bg.jpg',
};

/** High-resolution architectural venue preview card used in Step 4 style picker */
export function VenueMiniPreview({ themeId }: { themeId: ArenaThemeId }) {
  return (
    <div className="relative h-32 w-full overflow-hidden rounded-xl border border-black/10">
      <img
        src={VENUE_IMAGE_MAP[themeId]}
        alt={themeId}
        className="h-full w-full object-cover transition-transform duration-500 hover:scale-105"
      />
      <div
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            themeId === 'roundtable'
              ? 'linear-gradient(180deg, transparent 55%, rgba(255,255,255,0.22) 100%)'
              : 'linear-gradient(180deg, transparent 45%, rgba(0,0,0,0.42) 100%)',
        }}
      />
    </div>
  );
}

/** Real cinematic venue stage backdrop with smart legibility scrim & directional spotlight */
export function DebateHallScene({
  themeId,
  activeSide,
}: {
  themeId: ArenaThemeId;
  activeSide: Side | null;
}) {
  const isLight = themeId === 'roundtable';

  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden">
      {/* Real Architectural Venue Photography */}
      <img
        src={VENUE_IMAGE_MAP[themeId]}
        alt=""
        className="h-full w-full object-cover object-center transition-transform duration-700"
        style={{
          opacity: isLight ? 0.52 : themeId === 'studio' ? 0.44 : 0.48,
          filter: isLight ? 'contrast(0.98) saturate(1.04)' : 'contrast(1.06)',
        }}
      />

      {/* Smart Center Reading Scrim so speech text is always effortlessly legible */}
      <div
        className="absolute inset-0"
        style={{
          background: isLight
            ? 'radial-gradient(ellipse 58% 72% at 50% 46%, rgba(255,255,255,0.88) 0%, rgba(248,247,243,0.62) 55%, rgba(247,246,242,0.18) 100%)'
            : themeId === 'studio'
              ? 'radial-gradient(ellipse 62% 76% at 50% 48%, rgba(16,19,24,0.86) 0%, rgba(17,20,26,0.68) 58%, rgba(14,16,21,0.42) 100%)'
              : 'radial-gradient(ellipse 62% 76% at 50% 48%, rgba(14,9,6,0.82) 0%, rgba(14,9,6,0.62) 58%, rgba(12,8,6,0.38) 100%)',
        }}
      />

      {/* Active-Side Directional Spotlight Cone */}
      {activeSide && (
        <div
          className="absolute inset-0 transition-opacity duration-500"
          style={{
            background:
              activeSide === 'pro'
                ? isLight
                  ? 'radial-gradient(ellipse 42% 65% at 14% 52%, rgba(198,71,57,0.14), transparent 72%)'
                  : 'radial-gradient(ellipse 42% 65% at 14% 52%, rgba(226,91,52,0.22), transparent 72%)'
                : isLight
                  ? 'radial-gradient(ellipse 42% 65% at 86% 52%, rgba(47,111,192,0.14), transparent 72%)'
                  : 'radial-gradient(ellipse 42% 65% at 86% 52%, rgba(58,124,198,0.22), transparent 72%)',
          }}
        />
      )}

      {themeId === 'studio' && (
        <div className="studio-color-bars absolute inset-x-0 bottom-0 h-[3px] opacity-60" />
      )}
    </div>
  );
}
