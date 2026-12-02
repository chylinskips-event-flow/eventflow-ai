/** Dekoracyjne tło nagłówków w kolorze organizatora: delikatne światło i pierścień. */
export function HeroBackdrop() {
  return (
    <>
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0"
        style={{
          background:
            "radial-gradient(55% 75% at 90% 0%, rgb(255 255 255 / 0.22), transparent 65%), radial-gradient(45% 65% at 0% 100%, rgb(0 0 0 / 0.22), transparent 70%)",
        }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -right-24 -bottom-24 size-80 rounded-full border-[40px] border-current opacity-[0.07] md:size-[28rem]"
      />
    </>
  );
}
