/** Decorative, not a chart of live quotes. */
export function CanvasIllustration() {
  return (
    <svg className="canvas-art" viewBox="0 0 340 196" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id="paper" x2=".25" y2="1">
          <stop stopColor="var(--paper-top)" />
          <stop offset="1" stopColor="var(--paper-bottom)" />
        </linearGradient>
        <linearGradient id="wash" x2="0" y2="1">
          <stop stopColor="#9079ff" stopOpacity=".43" />
          <stop offset="1" stopColor="#927bff" stopOpacity="0" />
        </linearGradient>
        <linearGradient id="ink" x2="1" y2="0">
          <stop stopColor="#a69aff" />
          <stop offset="1" stopColor="#6550fa" />
        </linearGradient>
        <filter id="lift" x="-70%" y="-70%" width="240%" height="260%">
          <feDropShadow dx="0" dy="12" stdDeviation="11" floodColor="#4938bc" floodOpacity=".12" />
          <feDropShadow dx="0" dy="3" stdDeviation="3" floodColor="#393372" floodOpacity=".08" />
        </filter>
        <path
          id="trend"
          d="M0 50 11 43 19 46 33 29 41 33 52 22 66 34 74 31 82 37 100 14 109 21 125 3"
        />
        <path id="spark" d="M0-10Q1-1 10 0 1 1 0 10-1 1-10 0-1-1 0-10Z" />
      </defs>
      <g stroke="var(--paper-edge)" fill="url(#paper)" filter="url(#lift)">
        <g transform="translate(32 63) rotate(-13 62 47)">
          <rect width="122" height="91" rx="13" />
          <rect x="14" y="14" width="42" height="5" rx="2.5" fill="var(--paper-edge)" />
          <g stroke="none" fill="#aa9bfa">
            <rect x="14" y="56" width="8" height="19" rx="3" opacity=".52" />
            <rect x="28" y="40" width="8" height="35" rx="3" />
            <rect x="42" y="48" width="8" height="27" rx="3" opacity=".5" />
            <rect x="56" y="29" width="8" height="46" rx="3" />
          </g>
        </g>
        <g transform="translate(192 63) rotate(13 58 44)">
          <rect width="115" height="90" rx="13" />
          <g strokeWidth="9">
            <circle cx="76" cy="44" r="21" stroke="#ab9bff" />
            <path d="M76 23a21 21 0 0 1 21 21" stroke="#7160eb" />
            <path d="M97 46a21 21 0 0 1-9 15" stroke="#67ddbb" />
          </g>
        </g>
      </g>
      <g transform="translate(87 35)" filter="url(#lift)">
        <rect width="166" height="128" rx="16" stroke="var(--paper-edge)" fill="url(#paper)" />
        <circle cx="25" cy="24" r="8" fill="url(#ink)" />
        <path
          d="M41 20h36m-36 9h22"
          stroke="var(--paper-line)"
          strokeWidth="5"
          strokeLinecap="round"
        />
        <rect x="114" y="15" width="35" height="18" rx="9" fill="#38cf9d" fillOpacity=".18" />
        <path
          d="m124 27 5-5 4 3 5-5m-4 0h4v4"
          stroke="#13ae80"
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeWidth="1.6"
        />
        <g transform="translate(20 48)">
          <path
            d="M0 5h126M0 25h126M0 45h126M0 65h126"
            stroke="var(--paper-edge)"
            strokeDasharray="3 3"
          />
          <use
            href="#trend"
            fill="none"
            stroke="url(#ink)"
            strokeWidth="3.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
          <path
            d="M0 50 11 43 19 46 33 29 41 33 52 22 66 34 74 31 82 37 100 14 109 21 125 3V68H0Z"
            fill="url(#wash)"
          />
          <circle cx="125" cy="3" r="10" fill="#7761ff" opacity=".14" />
          <circle cx="125" cy="3" r="5" fill="#674ffd" stroke="var(--paper-top)" strokeWidth="2" />
        </g>
      </g>
      <g fill="#9983ff">
        <use href="#spark" transform="translate(58 40) scale(1.15)" />
        <use href="#spark" transform="translate(273 33) scale(.95)" />
        <use href="#spark" transform="translate(301 51) scale(.5)" />
        <circle cx="31" cy="56" r="2.6" opacity=".55" />
        <circle cx="313" cy="146" r="3" opacity=".6" />
      </g>
    </svg>
  );
}
