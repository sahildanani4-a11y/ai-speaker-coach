'use client';

import React from 'react';

export type MascotMood = 'idle' | 'ready' | 'recording' | 'thinking' | 'celebrate' | 'encourage';

interface CoachMascotProps {
  mood: MascotMood;
  size?: number;
}

/**
 * Custom original Articulate character: "Echo", a cute floating studio mic-bot buddy
 * with a glowing LED visor face, mood-reactive eyes, antenna beacon, and bobbing arms.
 */
export function CoachMascot({ mood, size = 76 }: CoachMascotProps) {
  const animClass =
    mood === 'recording'
      ? 'animate-mascot-bob'
      : mood === 'celebrate'
      ? 'animate-mascot-cheer'
      : mood === 'thinking'
      ? 'animate-pulse'
      : '';

  const accentColor =
    mood === 'recording'
      ? '#FF4B4B'
      : mood === 'thinking'
      ? '#1CB0F6'
      : mood === 'encourage'
      ? '#FF9600'
      : '#58CC02';

  const accentDark =
    mood === 'recording'
      ? '#EA2B2B'
      : mood === 'thinking'
      ? '#1899D6'
      : mood === 'encourage'
      ? '#CC7800'
      : '#46A302';

  const eyeColor =
    mood === 'recording'
      ? '#FF7676'
      : mood === 'thinking'
      ? '#66D1FF'
      : mood === 'encourage'
      ? '#FFC800'
      : '#7EFF4D';

  return (
    <div
      className={`flex-shrink-0 select-none ${animClass}`}
      style={{ width: size, height: size }}
      aria-hidden="true"
    >
      <svg viewBox="0 0 100 100" fill="none" className="w-full h-full">
        {/* Soft hover shadow */}
        <ellipse cx="50" cy="91" rx="22" ry="4.5" fill="#0B1317" opacity="0.65" />

        {/* Antenna stem + mood beacon */}
        <rect x="47.5" y="10" width="5" height="12" rx="2.5" fill="#4B5E68" />
        <circle cx="50" cy="9" r="5.5" fill={accentColor} stroke={accentDark} strokeWidth="2" />
        <circle cx="48.2" cy="7.3" r="1.6" fill="#FFFFFF" opacity="0.7" />

        {/* Side ear-dial pods */}
        <rect x="8" y="42" width="10" height="19" rx="5" fill={accentColor} stroke={accentDark} strokeWidth="2" />
        <rect x="82" y="42" width="10" height="19" rx="5" fill={accentColor} stroke={accentDark} strokeWidth="2" />

        {/* Floating stubby arms */}
        {mood === 'celebrate' ? (
          <>
            <rect x="6" y="18" width="9" height="22" rx="4.5" transform="rotate(-28 10 29)" fill="#37464F" stroke="#4B5E68" strokeWidth="1.5" />
            <rect x="85" y="18" width="9" height="22" rx="4.5" transform="rotate(28 90 29)" fill="#37464F" stroke="#4B5E68" strokeWidth="1.5" />
          </>
        ) : (
          <>
            <circle cx="14" cy="72" r="5.5" fill="#37464F" stroke="#4B5E68" strokeWidth="1.5" />
            <circle cx="86" cy="72" r="5.5" fill="#37464F" stroke="#4B5E68" strokeWidth="1.5" />
          </>
        )}

        {/* Rounded capsule mic-bot body */}
        <rect
          x="17"
          y="21"
          width="66"
          height="60"
          rx="26"
          fill="#263842"
          stroke="#4B5E68"
          strokeWidth="3"
        />

        {/* Subtle glossy crown highlight */}
        <path
          d="M32 28 H68"
          stroke="#FFFFFF"
          strokeWidth="3"
          strokeLinecap="round"
          opacity="0.14"
        />

        {/* Dark OLED visor screen */}
        <rect x="24" y="31" width="52" height="33" rx="14" fill="#0F191E" stroke={accentColor} strokeWidth="2" />

        {/* Expressive LED eyes */}
        {mood === 'celebrate' ? (
          <>
            <path d="M33 48 Q39 40 45 48" stroke={eyeColor} strokeWidth="4" strokeLinecap="round" />
            <path d="M55 48 Q61 40 67 48" stroke={eyeColor} strokeWidth="4" strokeLinecap="round" />
          </>
        ) : mood === 'thinking' ? (
          <>
            <rect x="34" y="42" width="10" height="7" rx="3.5" fill={eyeColor} />
            <rect x="56" y="42" width="10" height="7" rx="3.5" fill={eyeColor} />
          </>
        ) : mood === 'recording' ? (
          <>
            <circle cx="39" cy="45" r="5.5" fill={eyeColor} />
            <circle cx="61" cy="45" r="5.5" fill={eyeColor} />
            <circle cx="37.2" cy="43.2" r="1.8" fill="#FFFFFF" />
            <circle cx="59.2" cy="43.2" r="1.8" fill="#FFFFFF" />
          </>
        ) : mood === 'ready' ? (
          <>
            <rect x="35" y="40" width="8" height="11" rx="4" fill={eyeColor} />
            <rect x="57" y="40" width="8" height="11" rx="4" fill={eyeColor} />
          </>
        ) : (
          <>
            <rect x="34" y="39" width="9" height="13" rx="4.5" fill={eyeColor} />
            <rect x="57" y="39" width="9" height="13" rx="4.5" fill={eyeColor} />
            <circle cx="37" cy="42.5" r="1.7" fill="#FFFFFF" />
            <circle cx="60" cy="42.5" r="1.7" fill="#FFFFFF" />
          </>
        )}

        {/* LED mouth / live sound bar */}
        {mood === 'recording' ? (
          <g fill={eyeColor}>
            <rect x="40" y="54" width="3" height="6" rx="1.5" />
            <rect x="45.5" y="52" width="3" height="8" rx="1.5" />
            <rect x="51" y="53" width="3" height="7" rx="1.5" />
            <rect x="56.5" y="54.5" width="3" height="5" rx="1.5" />
          </g>
        ) : mood === 'thinking' ? (
          <g fill={eyeColor}>
            <circle cx="43" cy="56" r="2" />
            <circle cx="50" cy="56" r="2" />
            <circle cx="57" cy="56" r="2" />
          </g>
        ) : (
          <path
            d={mood === 'celebrate' ? 'M42 54 Q50 61 58 54' : 'M44 55 Q50 59.5 56 55'}
            stroke={eyeColor}
            strokeWidth="2.8"
            strokeLinecap="round"
            fill="none"
          />
        )}

        {/* Mic grille detail on chin */}
        <g fill="#4B5E68">
          <circle cx="39" cy="72" r="1.8" />
          <circle cx="46.3" cy="72" r="1.8" />
          <circle cx="53.6" cy="72" r="1.8" />
          <circle cx="61" cy="72" r="1.8" />
        </g>

        {/* Little floating accent base collar */}
        <rect x="37" y="81" width="26" height="4.5" rx="2.25" fill={accentColor} />
      </svg>
    </div>
  );
}
