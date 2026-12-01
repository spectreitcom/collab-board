import type { Board } from '@board/contracts';
import { Button } from '@board/ui/components/button';
import { cn } from '@board/ui/lib/utils';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Star } from 'lucide-react';

import { boardsApi } from '~/services/api-client';

import { boardKeys } from '../queries';

export function FavoriteButton({ board, className }: { board: Board; className?: string }) {
  const queryClient = useQueryClient();
  const toggle = useMutation({
    mutationFn: () =>
      board.isFavorite ? boardsApi.unfavorite(board.id) : boardsApi.favorite(board.id),
    onSettled: () => queryClient.invalidateQueries({ queryKey: boardKeys.all }),
  });
  const label = board.isFavorite
    ? `Remove ${board.name} from favorites`
    : `Add ${board.name} to favorites`;

  return (
    <Button
      variant="ghost"
      size="icon"
      aria-label={label}
      aria-pressed={board.isFavorite}
      disabled={toggle.isPending}
      onClick={(event) => {
        event.preventDefault();
        event.stopPropagation();
        toggle.mutate();
      }}
      className={className}
    >
      <Star
        className={cn('size-4', board.isFavorite && 'fill-amber-400 text-amber-500')}
        aria-hidden
      />
    </Button>
  );
}
