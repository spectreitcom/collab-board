import { Button } from '@board/ui/components/button';
import { Copy } from 'lucide-react';
import { useState } from 'react';

/** A one-time secret link (invitation, share link) with a copy button. */
export function CopyableLink({
  link,
  label,
  children,
}: {
  link: string;
  label: string;
  children: React.ReactNode;
}) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="grid gap-2 rounded-lg border bg-muted/40 p-3" role="status">
      <p className="text-sm">{children}</p>
      <div className="flex gap-2">
        <input
          readOnly
          aria-label={label}
          value={link}
          className="h-9 min-w-0 flex-1 rounded-md border bg-background px-3 font-mono text-xs"
          onFocus={(event) => event.target.select()}
        />
        <Button
          variant="outline"
          onClick={() => void navigator.clipboard.writeText(link).then(() => setCopied(true))}
        >
          <Copy aria-hidden />
          {copied ? 'Copied' : 'Copy'}
        </Button>
      </div>
    </div>
  );
}
