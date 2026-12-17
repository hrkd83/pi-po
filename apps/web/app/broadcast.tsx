import { piPoMark } from "@pocket/design-tokens";

/** Two employees and a single bulletin, with the paired beats of pi-po. */
export function Broadcast() {
  return (
    <svg
      aria-hidden="true"
      className="broadcast"
      viewBox="0 0 460 264"
      fill="none"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <g stroke="#90D7C7" strokeWidth="1.4">
        <path d="M38 198a192 192 0 0 1 384 0" />
        <path d="M63 198a167 167 0 0 1 334 0" strokeDasharray="3 7" />
        <path d="M90 198a140 140 0 0 1 280 0" />
      </g>
      <circle cx="92" cy="65" r="5" fill="#009A85" />
      <circle cx="378" cy="111" r="5" fill="#FF604E" />
      <path
        d="M388 45c-8 0-11 4-11 12 0-8-4-12-12-12 8 0 12-4 12-12 0 8 3 12 11 12Z"
        fill="#00766B"
      />
      <path
        d="M57 41c-6 0-9 3-9 9 0-6-3-9-9-9 6 0 9-3 9-9 0 6 3 9 9 9Z"
        fill="#FF604E"
      />

      {/* The two pulses open out from the sides of the bulletin. */}
      <g stroke="#00766B" strokeWidth="5">
        <path d="M157 60q-12 14 0 28m-11-38q-21 24 0 48" />
        <path d="M303 60q12 14 0 28m11-38q21 24 0 48" />
      </g>
      <rect x="176" y="29" width="108" height="94" rx="21" fill="#00766B" />
      <g transform="rotate(-7 230 74)">
        <rect x="186" y="15" width="87" height="94" rx="13" fill="#FEFEFC" />
        <image x="196" y="25" width="34" height="34" href={piPoMark} />
        <g stroke="#79C8B7" strokeWidth="5">
          <path d="M201 68h57m-57 12h40" />
        </g>
      </g>
      <path
        d="M176 66c0 7 7 11 15 13l32 9q7 2 14 0l32-9c8-2 15-6 15-13v35a22 22 0 0 1-22 22h-12l-23 16v-16h-29a22 22 0 0 1-22-22Z"
        fill="#079A82"
      />
      <path
        d="m187 94 35 10a30 30 0 0 0 16 0l35-10"
        stroke="#96EDDB"
        strokeWidth="2"
        strokeDasharray="3 5"
      />
      <circle
        cx="269"
        cy="30"
        r="14"
        fill="#FF604E"
        stroke="#FFF"
        strokeWidth="4"
      />

      {/* Left portrait. */}
      <path
        d="M49 149c-9-22 10-52 38-52 25 0 39 15 39 38v48H65c-20 0-31-10-16-34Z"
        fill="#10363D"
      />
      <circle cx="55" cy="107" r="21" fill="#10363D" />
      <path d="M47 126q5-15 21-22" stroke="#FF8069" strokeWidth="6" />
      <path d="M77 168v24l28 9 5-42Z" fill="#FFA982" />
      <path
        d="M114 116q15 7 14 27l6 12-6 2c-3 18-10 24-23 22-13-3-21-12-23-22-12 1-15-16-3-17q24 1 35-24Z"
        fill="#FFC39C"
      />
      <path
        d="M102 135q4-4 10-1m7 30q-7 1-10-4"
        stroke="#10363D"
        strokeWidth="2.6"
      />
      <ellipse cx="114" cy="144" rx="2.3" ry="3.3" fill="#10363D" />
      <ellipse cx="102" cy="154" rx="6.5" ry="3.5" fill="#FF926C" />
      <circle cx="79" cy="156" r="4" fill="#FFDD6D" />
      <path d="M77 178q13 13 31 13l36 20 21 45H14q2-54 37-68Z" fill="#00766B" />
      <path d="M70 181q12 20 35 18" stroke="#86DCC6" strokeWidth="5" />
      <path d="m47 217 43 39m33-50 15 35" stroke="#00564F" strokeWidth="2.8" />
      <rect
        x="160"
        y="171"
        width="31"
        height="59"
        rx="7"
        fill="#10363D"
        transform="rotate(18 160 171)"
      />
      <circle cx="178" cy="186" r="3" fill="#A5E9D4" />
      <path
        d="m130 234 14-24q4-5 10 0l5 5 14-9q5-2 7 3c2 6-4 17-14 25l-25 22h-25Z"
        fill="#FFC39C"
      />
      <path d="m86 256 40-36 31 27-7 9Z" fill="#009B86" />
      <path d="m134 223 21 18" stroke="#CFF4E8" strokeWidth="3" />

      {/* Right portrait. */}
      <path d="M308 256q2-50 36-63l37-12q52 5 63 75Z" fill="#F8664F" />
      <path d="m345 199 14-49 28 10 4 30-20 23Z" fill="#CB795C" />
      <path
        d="M330 120c-6 8-7 15-7 23l-7 11 7 3c0 18 12 27 28 24q16-3 22-24c12 2 18-14 6-18l-4-26Z"
        fill="#E79A76"
      />
      <path
        d="M323 130c-11-2-15-15-5-22 10-6 19-2 28-11 15-12 31-7 36 4 20-6 32 15 21 30q-4 5-3 13t-11 17l-8 3-1-10c10-6 6-20-5-15l-5 7-6-1 2-19-8-10q-11 15-35 14Z"
        fill="#10363D"
      />
      <g stroke="#10363D" strokeWidth="2.6">
        <circle cx="338" cy="145" r="10" />
        <path d="m348 144 24-4m-44 2-7-1m11 26q6 1 10-4" />
      </g>
      <ellipse cx="335" cy="145" rx="2.2" ry="3.1" fill="#10363D" />
      <path
        d="m346 190 21 16 23-23 13 6-21 33-15-12-13 10-16-26Z"
        fill="#FFF7E9"
      />
      <path d="M367 213v43m45-39-12 39" stroke="#CD483C" strokeWidth="2.5" />
      <circle cx="375" cy="227" r="2.4" fill="#FFF7E9" />
      <circle cx="375" cy="245" r="2.4" fill="#FFF7E9" />
      <rect
        x="267"
        y="176"
        width="32"
        height="60"
        rx="7"
        fill="#10363D"
        transform="rotate(-18 267 176)"
      />
      <circle cx="278" cy="181" r="3" fill="#A5E9D4" />
      <path
        d="m323 231-13-29q-4-4-8 0l-2 8-15-9q-7-2-7 5c0 14 6 18 16 26l13 20Z"
        fill="#E79A76"
      />
      <path d="M290 256q2-11 22-32l38 32Z" fill="#FF8264" />
      <path d="m309 222-15 16" stroke="#FFF7E9" strokeWidth="3" />
      <path d="M6 256h448" stroke="#10363D" strokeWidth="2.6" />
      <path
        d="m193 167 8-9m-17 4 3-9m77 9-6-9m-4 17-11-4"
        stroke="#FF604E"
        strokeWidth="4"
      />
    </svg>
  );
}
