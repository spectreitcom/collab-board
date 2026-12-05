import {
  UML_MEMBER_TEXT_MAX_LENGTH,
  type UmlClassElement,
  type UmlClassMember,
  type UmlClassSection,
} from '@board/contracts';
import { Button } from '@board/ui/components/button';
import { ArrowDown, ArrowUp, Plus, Trash2 } from 'lucide-react';
import { useState } from 'react';

import {
  addUmlMember,
  deleteUmlMember,
  moveUmlMember,
  updateUmlMember,
} from '../../model/uml-class-commands';

const ICON_BUTTON =
  'grid size-6 place-items-center rounded-md border outline-none hover:bg-accent focus-visible:ring-[3px] focus-visible:ring-ring/50 disabled:pointer-events-none disabled:opacity-40 [&_svg]:size-3.5';

const NOUN: Record<UmlClassSection, string> = { attributes: 'attribute', methods: 'method' };

/** A text field that commits on blur or Enter (one undo step) and reverts on Escape. */
function MemberText({
  element,
  member,
  label,
  disabled,
}: {
  element: UmlClassElement;
  member: UmlClassMember;
  label: string;
  disabled: boolean;
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    if (draft === null) return;
    setDraft(null);
    updateUmlMember(element.id, member.id, { text: draft });
  };
  return (
    <input
      aria-label={label}
      value={draft ?? member.text}
      maxLength={UML_MEMBER_TEXT_MAX_LENGTH}
      disabled={disabled}
      spellCheck={false}
      onChange={(event) => setDraft(event.target.value)}
      onBlur={commit}
      onKeyDown={(event) => {
        if (event.key === 'Enter') commit();
        if (event.key === 'Escape') setDraft(null);
      }}
      className={`h-7 w-full rounded-md border bg-transparent px-2 text-sm outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 ${member.static ? 'underline' : ''}`}
    />
  );
}

/** One compartment of the selected class: member text, static flag, reorder, add and delete. */
export function UmlClassMembers({
  element,
  section,
  disabled = false,
}: {
  element: UmlClassElement;
  section: UmlClassSection;
  disabled?: boolean;
}) {
  const members = element.properties[section];
  const noun = NOUN[section];
  return (
    <div className="grid gap-1.5">
      {members.length === 0 ? (
        <p className="text-xs text-muted-foreground">No {section}.</p>
      ) : (
        <ul className="grid gap-1">
          {members.map((member, index) => {
            const label = member.text || `${noun} ${index + 1}`;
            return (
              <li key={member.id} className="grid gap-1 rounded-md border p-1.5">
                <MemberText
                  element={element}
                  member={member}
                  label={`Text of ${noun} ${index + 1}`}
                  disabled={disabled}
                />
                <div className="flex items-center gap-2 text-xs">
                  <label className="flex items-center gap-1">
                    <input
                      type="checkbox"
                      aria-label={`Static ${label}`}
                      checked={member.static}
                      disabled={disabled}
                      onChange={(event) =>
                        updateUmlMember(element.id, member.id, { static: event.target.checked })
                      }
                    />
                    Static
                  </label>
                  <span className="ml-auto flex gap-1">
                    <button
                      type="button"
                      aria-label={`Move up ${label}`}
                      title="Move up"
                      className={ICON_BUTTON}
                      disabled={disabled || index === 0}
                      onClick={() => moveUmlMember(element.id, member.id, -1)}
                    >
                      <ArrowUp />
                    </button>
                    <button
                      type="button"
                      aria-label={`Move down ${label}`}
                      title="Move down"
                      className={ICON_BUTTON}
                      disabled={disabled || index === members.length - 1}
                      onClick={() => moveUmlMember(element.id, member.id, 1)}
                    >
                      <ArrowDown />
                    </button>
                    <button
                      type="button"
                      aria-label={`Delete ${noun} ${label}`}
                      title={`Delete ${noun}`}
                      className={ICON_BUTTON}
                      disabled={disabled}
                      onClick={() => deleteUmlMember(element.id, member.id)}
                    >
                      <Trash2 />
                    </button>
                  </span>
                </div>
              </li>
            );
          })}
        </ul>
      )}
      <Button
        size="sm"
        variant="outline"
        disabled={disabled}
        onClick={() => addUmlMember(element.id, section, null)}
      >
        <Plus aria-hidden />
        Add {noun}
      </Button>
    </div>
  );
}
