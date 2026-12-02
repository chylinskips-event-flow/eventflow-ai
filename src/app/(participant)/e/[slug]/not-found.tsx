import { CalendarX2 } from "lucide-react";
import { StatusScreen } from "@/components/status-screen";

// notFound() ze strony wydarzenia (nieistniejący slug): HTTP 404 z polskim komunikatem.
// Bez logo Eventro — strony wydarzeń mogą działać pod marką organizatora.
export default function EventNotFound() {
  return (
    <StatusScreen icon={CalendarX2} title="Wydarzenie nie zostało znalezione" showLogo={false}>
      <p>Sprawdź, czy adres jest poprawny. Jeśli link masz od organizatora, poproś go o aktualny.</p>
    </StatusScreen>
  );
}
