import type { CloudReply } from '../cloud/types';
import type { ExtMessage } from '../shared/messages';
import { CREW_NOTE_MAX, ago, crewNoteOf, inCrew, parseCrewTags, watchCrewNotes } from '../shared/crewNotes';

// The crew note under your own note, at the table and in the player database:
// a shared text and a few short tags, saved to the crew a moment after typing.

const SAVE_DELAY_MS = 800;

export class CrewNoteBox {
  private readonly text: HTMLTextAreaElement;
  private readonly tags: HTMLInputElement;
  private readonly meta: HTMLElement;
  private readonly msg: HTMLElement;
  private pid: string | null = null;
  private name = '';
  private timer: ReturnType<typeof setTimeout> | null = null;

  constructor(private readonly box: HTMLElement) {
    box.innerHTML = '<label>Crew note <small class="cn-meta"></small></label>'
      + `<textarea class="cn-text" spellcheck="false" maxlength="${CREW_NOTE_MAX}" placeholder="What the crew should know about this player…"></textarea>`
      + '<input class="cn-tags" spellcheck="false" placeholder="Crew tags, comma separated: reg, alt?, tilts" />'
      + '<div class="cn-msg"></div>';
    this.text = box.querySelector('.cn-text') as HTMLTextAreaElement;
    this.tags = box.querySelector('.cn-tags') as HTMLInputElement;
    this.meta = box.querySelector('.cn-meta') as HTMLElement;
    this.msg = box.querySelector('.cn-msg') as HTMLElement;
    box.hidden = true;
    const edited = (): void => {
      if (this.timer) clearTimeout(this.timer);
      this.timer = setTimeout(() => this.flush(), SAVE_DELAY_MS);
    };
    this.text.addEventListener('input', edited);
    this.tags.addEventListener('input', edited);
    // Another member's edit came in: show it unless you are typing here.
    void watchCrewNotes(() => { if (!this.timer) this.fill(); });
  }

  /** Shows this player's crew note; null (or hero) hides the box. */
  show(pid: string | null, name: string): void {
    this.flush();
    this.pid = pid;
    this.name = name;
    this.msg.textContent = '';
    void watchCrewNotes(() => {}).then(() => this.fill());
  }

  /** Saves an edit still waiting on its delay. */
  flush(): void {
    if (!this.timer || !this.pid) return;
    clearTimeout(this.timer);
    this.timer = null;
    const note = { playerId: this.pid, name: this.name, text: this.text.value.trim(), tags: parseCrewTags(this.tags.value) };
    this.msg.textContent = 'Saving…';
    void chrome.runtime.sendMessage({ type: 'CLOUD', op: 'crewNote', note } as ExtMessage)
      .then((r: CloudReply) => { this.msg.textContent = r.error ? `Not saved: ${r.error}` : ''; })
      .catch(() => { this.msg.textContent = 'Not saved: the extension did not answer.'; });
  }

  private fill(): void {
    this.box.hidden = !this.pid || !inCrew();
    if (this.box.hidden || !this.pid) return;
    const note = crewNoteOf(this.pid);
    // Only when different: setting a field moves the caret to its end.
    const text = note?.text ?? '';
    const tags = note?.tags.join(', ') ?? '';
    if (this.text.value.trim() !== text) this.text.value = text;
    if (parseCrewTags(this.tags.value).join(', ') !== tags) this.tags.value = tags;
    this.meta.textContent = note ? `· ${note.byName}, ${ago(note.at)}` : '';
  }
}
