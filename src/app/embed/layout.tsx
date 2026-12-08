// Formularz do osadzenia: przezroczyste tło, żeby ramka wtapiała się w stronę organizatora.
export default function EmbedLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <style>{"html,body{background:transparent !important;min-height:0 !important}"}</style>
      {children}
    </>
  );
}
