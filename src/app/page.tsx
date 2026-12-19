export default function Inicio() {
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center bg-[#f5faf7] px-5 py-12 text-center text-[#113e37]">
      <svg
        aria-hidden="true"
        viewBox="0 0 180 148"
        className="mb-6 w-40 sm:w-48"
        fill="none"
      >
        <ellipse cx="91" cy="131" rx="59" ry="6" fill="#dcece5" />
        <g
          stroke="#113e37"
          strokeWidth="4"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <g transform="rotate(-8 86 76)">
            <rect x="39" y="34" width="96" height="88" rx="16" fill="#113e37" />
            <rect x="35" y="28" width="96" height="88" rx="16" fill="#fff" />
            <path
              d="M35 56V44a16 16 0 0 1 16-16h64a16 16 0 0 1 16 16v12Z"
              fill="#57dcb0"
            />
            <path d="M59 19v18m48-18v18" strokeWidth="7" />
            <path d="m63 83 12 12 27-25" stroke="#087c60" strokeWidth="8" />
          </g>
          <circle cx="128" cy="104" r="25" fill="#ffda76" />
          <path d="M128 90v15l9 5" />
          <path d="m144 38 9-7m-4 19 12-1M23 81l-9-4" stroke="#087c60" />
        </g>
      </svg>
      <h1 className="text-6xl font-bold tracking-[-0.065em] sm:text-7xl">
        Turno<span className="text-[#087c60]">Ya</span>
      </h1>
      <p className="mt-3 text-base text-[#41635b] sm:text-lg">
        Agenda de citas y recordatorios
      </p>
    </main>
  );
}
