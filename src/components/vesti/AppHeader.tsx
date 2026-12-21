import { Link } from "@tanstack/react-router";
import { Plus, Bell, Zap } from "lucide-react";
import { useReceipts } from "@/lib/vesti/receipts";
import { Wordmark } from "@/components/vesti/Wordmark";
import { isGmailEnabled } from "@/lib/native";

interface Props {
  title?: string;
}

export function AppHeader({ title: _title }: Props) {
  const { receipts: all } = useReceipts();
  const pendingCount = all.filter((r) => r.status === "pending").length;

  return (
    <header className="sticky top-0 z-30 bg-cream text-ink px-6 sm:px-8 pt-[max(env(safe-area-inset-top),1.75rem)] pb-5 flex justify-between items-center border-b border-taupe">
      <Link to="/" className="block leading-none">
        <Wordmark className="text-[26px]" />
      </Link>
      <div className="flex gap-2 items-center">
        <Link
          to="/morning"
          aria-label="Right now"
          title="Right now"
          className="size-9 grid place-items-center text-ink/70 hover:text-ink transition active:scale-95"
        >
          <Zap className="size-[18px]" strokeWidth={1} />
        </Link>
        {isGmailEnabled() && (
          <Link
            to="/inbox"
            aria-label={`Receipt inbox${pendingCount > 0 ? `, ${pendingCount} pending` : ""}`}
            className="relative size-9 grid place-items-center text-ink/70 hover:text-ink transition active:scale-95"
          >
            <Bell className="size-[18px]" strokeWidth={1} />
            {pendingCount > 0 && (
              <span
                aria-hidden
                className="absolute top-2 right-2 size-[5px] rounded-full bg-mauve/70"
              />
            )}
          </Link>
        )}
        <Link
          to="/add"
          aria-label="Add item"
          className="size-9 grid place-items-center text-ink/70 hover:text-ink transition active:scale-95"
        >
          <Plus className="size-[19px]" strokeWidth={1} />
        </Link>
      </div>
    </header>
  );
}
