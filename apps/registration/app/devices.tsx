import { piPoLogo, piPoMark } from "@pocket/design-tokens";

/** Illustrate the same step on both devices, without copying a real QR or code. */
export function Devices({ step }: { step: number }) {
  return (
    <svg
      className="device-art"
      aria-hidden="true"
      viewBox="0 0 460 292"
      fill="none"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <defs>
        <linearGradient id="metal" x1="0" y1="0" x2="1" y2=".25">
          <stop stopColor="#86ACAC" />
          <stop offset=".06" stopColor="#D7EEEC" />
          <stop offset=".6" stopColor="#F6FDFA" />
          <stop offset=".93" stopColor="#BFD7D7" />
          <stop offset="1" stopColor="#749E9F" />
        </linearGradient>
        <linearGradient id="phone-glass" x1=".2" y1="0" x2=".8" y2="1">
          <stop stopColor="#FFF" />
          <stop offset="1" stopColor="#ECFAF7" />
        </linearGradient>
        <clipPath id="portraits">
          <rect x="56" y="105" width="111" height="124" rx="9" />
        </clipPath>
      </defs>
      <ellipse
        cx="215"
        cy="257"
        rx="202"
        ry="12"
        fill="#127567"
        opacity=".11"
      />
      <path
        d="M100 59C130 6 243 -4 301 51"
        stroke="#62B9A6"
        strokeWidth="2.3"
        strokeDasharray="2 8"
      />
      <circle cx="182" cy="19" r="5" fill="#FF604E" />
      <circle cx="241" cy="21" r="7.5" fill="#08786E" />
      <circle cx="241" cy="21" r="14" stroke="#55B5A2" />
      <path
        d="M31 116v16m-8-8h16M431 188v10m-5-5h10"
        stroke="#258C7B"
        strokeWidth="3"
      />

      {/* Company laptop */}
      <rect x="38" y="60" width="300" height="190" rx="14" fill="#10363D" />
      <rect x="41" y="62" width="294" height="187" rx="12" stroke="#406369" />
      <rect x="46" y="69" width="284" height="170" rx="6" fill="#fff" />
      <circle cx="188" cy="64.5" r="1.3" fill="#789A9D" />
      <image x="57" y="77" width="48" height="14" href={piPoLogo} />
      <path d="M46 96h284" stroke="#E3EEEC" />
      <g clipPath="url(#portraits)">
        <rect x="56" y="105" width="111" height="124" fill="#CFF4E8" />
        <circle cx="121" cy="148" r="51" fill="#E9FBF6" />
        {/* Two figures share a pocket. */}
        <path d="M97 229v-35a32 32 0 0 1 64 0v35" fill="#00766B" />
        <path d="M119 151h18v17c0 11-18 11-18 0Z" fill="#F1B58E" />
        <path
          d="M115 122c17-7 33 10 27 25l-6 8c-7 7-24 6-26-5-2-15-1-24 5-28Z"
          fill="#FBC29B"
        />
        <path
          d="M129 137c-6 3-18 3-23-4-6-9 5-17 13-16 15-4 34 3 29 24-1 7-7 12-12 13l2-8-5 1Z"
          fill="#123B42"
        />
        <circle cx="136" cy="145" r="4" fill="#FBC29B" />
        <path d="M116 143v1m-1 8 3-1" stroke="#163B3D" strokeWidth="1.7" />
        <path
          d="M58 194c0-11 4-18 10-25 4-23 29-24 37-6l11 23v14Z"
          fill="#123B42"
        />
        <path d="M52 234v-12c0-20 12-34 33-34s30 21 32 46" fill="#FF604E" />
        <path d="M78 177h15v15c0 9-15 8-15 0Z" fill="#C97C57" />
        <path
          d="M75 170c10 0 17-5 20-11 3 4 7 5 10 6v9c0 9-5 14-13 14s-14-5-17-18Z"
          fill="#DF9269"
        />
        <circle cx="77" cy="174" r="3.5" fill="#DF9269" />
        <path d="M98 171v1m-3 8 3 1" stroke="#14383A" strokeWidth="1.7" />
        <path d="M51 211q55 26 121-8v32H51Z" fill="#10363D" />
        <path
          d="M51 216q55 26 121-8"
          stroke="#66B6A8"
          strokeWidth="1.2"
          strokeDasharray="3 4"
        />
      </g>
      <image x="220" y="118" width="30" height="30" href={piPoMark} />
      <path d="M204 159h62m-51 9h40" stroke="#CFDFDC" strokeWidth="4" />
      {Array.from({ length: 6 }, (_, i) => (
        <circle
          key={i}
          cx={207.5 + i * 11}
          cy="186"
          r="3"
          fill={step >= 2 ? "#00766B" : "#88B8AC"}
        />
      ))}
      <rect x="190" y="199" width="90" height="14" rx="5" fill="#00766B" />
      <path d="M219 206h32" stroke="#CFF4E8" strokeWidth="3" />
      <path
        d="M12 246h352v3c0 5-10 10-17 10H29c-7 0-17-5-17-10Z"
        fill="url(#metal)"
        stroke="#426969"
        strokeWidth="1.8"
      />
      <path d="M152 246h71q-1 5-6 5h-59q-5 0-6-5" fill="#92B5B4" />

      {/* Personal phone */}
      <g transform="rotate(7 354 155)">
        <rect
          x="288"
          y="32"
          width="134"
          height="248"
          rx="27"
          fill="#002B32"
          opacity=".14"
        />
        <rect
          x="291"
          y="24"
          width="133"
          height="251"
          rx="27"
          fill="#0D3139"
          stroke="#08292F"
          strokeWidth="2"
        />
        <rect
          x="293"
          y="26"
          width="129"
          height="247"
          rx="25"
          stroke="#477277"
          strokeWidth="1.5"
        />
        <rect
          x="298"
          y="31"
          width="119"
          height="237"
          rx="21"
          fill="url(#phone-glass)"
        />
        <path
          d="M289 81v11m0 9v11m137-16v24"
          stroke="#123A43"
          strokeWidth="3"
        />
        <rect x="339" y="36" width="37" height="9" rx="4.5" fill="#0D3139" />
        <circle cx="369.5" cy="40.5" r="2.2" fill="#21505B" />
        <image x="329.5" y="62" width="56" height="16" href={piPoLogo} />
        <circle cx="357.5" cy="135" r="42" fill="#D2F5EA" />
        <circle cx="357.5" cy="135" r="33" fill="white" />
        <g stroke="#00766B" strokeWidth="3.6" transform="translate(357.5 135)">
          {step === 0 && (
            <>
              <circle cx="-7" cy="-7" r="10.5" />
              <path d="M1 1l16 16m-6-6 6-6M5 5l4-4" />
              <circle cx="-10" cy="-10" r="2.4" fill="#00766B" stroke="none" />
            </>
          )}
          {step === 1 && (
            <>
              <path d="M-19 -8v-6q0-5 5-5h6M8 -19h6q5 0 5 5v6M19 8v6q0 5-5 5H8M-8 19h-6q-5 0-5-5V8" />
              <path d="M-13 0h26" stroke="#FF604E" />
            </>
          )}
          {step === 2 && (
            <>
              <path d="M-16 -8v-3q0-5 5-5h3M8 -16h3q5 0 5 5v3M16 8v3q0 5-5 5H8M-8 16h-3q-5 0-5-5V8" />
              <path d="M-7 -5v3m14-3v3M-6 5q6 6 12 0" strokeWidth="2.8" />
            </>
          )}
          {step === 3 && <path d="m-14 0 9 9L14-10" strokeWidth="5" />}
        </g>
        <path d="M337 191h41m-53 8h65" stroke="#C2D8D5" strokeWidth="4" />
        <rect x="312" y="217" width="91" height="22" rx="7" fill="#00766B" />
        <path d="M337 228h41" stroke="#CFF4E8" strokeWidth="3" />
        <path d="M340 261h35" stroke="#10363D" strokeWidth="3" />
      </g>
      <path d="M423 21l4-12m6 19 12-8" stroke="#FF604E" strokeWidth="5.5" />
    </svg>
  );
}
