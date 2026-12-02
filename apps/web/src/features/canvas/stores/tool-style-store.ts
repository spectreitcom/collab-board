import {
  ColorSchema,
  FontSizeSchema,
  FontStyleSchema,
  FontWeightSchema,
  type FreehandTool,
  TextStyleSchema,
} from '@board/contracts';
import { z } from 'zod';
import { create } from 'zustand';

import { DEFAULT_TEXT_APPEARANCE, PEN_STYLE, type TextAppearance } from '../model/element-model';

const STORAGE_KEY = 'board.toolStyles';

/** Colour and width of new pen or highlighter strokes. */
export interface StrokeStyle {
  color: string;
  width: number;
}

const StrokeStyleSchema = z.object({ color: ColorSchema, width: z.number().min(1).max(64) });
const StoredSchema = z.object({
  pen: StrokeStyleSchema,
  highlighter: StrokeStyleSchema,
  text: z.object({
    textStyle: TextStyleSchema,
    fontSize: FontSizeSchema,
    fontWeight: FontWeightSchema,
    fontStyle: FontStyleSchema,
    color: ColorSchema,
  }),
});
type StoredStyles = z.infer<typeof StoredSchema>;

const DEFAULTS: StoredStyles = {
  pen: { color: PEN_STYLE.pen.color, width: PEN_STYLE.pen.width },
  highlighter: { color: PEN_STYLE.highlighter.color, width: PEN_STYLE.highlighter.width },
  text: DEFAULT_TEXT_APPEARANCE,
};

function load(): StoredStyles {
  try {
    if (typeof localStorage === 'undefined') return DEFAULTS;
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return DEFAULTS;
    const result = StoredSchema.safeParse(JSON.parse(raw));
    return result.success ? result.data : DEFAULTS;
  } catch {
    return DEFAULTS;
  }
}

function save(styles: StoredStyles): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(styles));
  } catch {
    // Storage unavailable (private mode): the styles last for the session.
  }
}

interface ToolStyleState extends StoredStyles {
  setStroke: (tool: FreehandTool, patch: Partial<StrokeStyle>) => void;
  setText: (patch: Partial<TextAppearance>) => void;
  reset: () => void;
}

/** Styles the pen, highlighter and text tools apply to new elements; remembered per browser. */
export const useToolStyleStore = create<ToolStyleState>()((set, get) => {
  const persist = () => {
    const { pen, highlighter, text } = get();
    save({ pen, highlighter, text });
  };
  return {
    ...load(),
    setStroke: (tool, patch) => {
      set({ [tool]: { ...get()[tool], ...patch } });
      persist();
    },
    setText: (patch) => {
      set({ text: { ...get().text, ...patch } });
      persist();
    },
    reset: () => {
      set(DEFAULTS);
      persist();
    },
  };
});
