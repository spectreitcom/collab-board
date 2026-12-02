import { normalizeUserUrl, parseVideoEmbed, VIDEO_PROVIDER_NAME } from '@board/contracts';
import { Button } from '@board/ui/components/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@board/ui/components/dialog';
import { Input } from '@board/ui/components/input';
import { Label } from '@board/ui/components/label';
import { useId, useState } from 'react';

import { insertLink } from '../../services/media';

/** Adds a link card; YouTube, Vimeo and Loom links become playable videos. */
export function LinkDialog({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const id = useId();
  const [value, setValue] = useState('');
  const [error, setError] = useState<string | null>(null);
  const url = normalizeUserUrl(value);
  const embed = url ? parseVideoEmbed(url) : null;

  const close = (next: boolean) => {
    onOpenChange(next);
    if (!next) {
      setValue('');
      setError(null);
    }
  };

  return (
    <Dialog open={open} onOpenChange={close}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Add a link or video</DialogTitle>
          <DialogDescription>
            Paste any web address. YouTube, Vimeo and Loom videos play right on the board.
          </DialogDescription>
        </DialogHeader>
        <form
          method="post"
          noValidate
          className="grid gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            if (!url) {
              setError('Enter a web address, e.g. https://example.com');
              return;
            }
            close(false);
            void insertLink(url);
          }}
        >
          <div className="grid gap-2">
            <Label htmlFor={id}>Address</Label>
            <Input
              id={id}
              type="url"
              inputMode="url"
              autoComplete="off"
              placeholder="https://"
              value={value}
              aria-invalid={error ? true : undefined}
              aria-describedby={`${id}-hint`}
              onChange={(event) => {
                setValue(event.target.value);
                setError(null);
              }}
            />
            <p
              id={`${id}-hint`}
              className={error ? 'text-sm text-destructive' : 'text-sm text-muted-foreground'}
            >
              {error ??
                (embed
                  ? `${VIDEO_PROVIDER_NAME[embed.provider]} video — it will play on the board.`
                  : url
                    ? 'A link card with a preview will be added.'
                    : ' ')}
            </p>
          </div>
          <DialogFooter>
            <Button type="submit">Add to board</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
