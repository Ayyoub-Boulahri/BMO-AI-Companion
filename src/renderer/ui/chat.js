// Chat panel: text input, BMO's speech bubble (streaming typewriter) and the chat log.

const CHAR_MS = 28;

export class Chat {
  /**
   * @param {{form: HTMLFormElement, input: HTMLInputElement, bubble: HTMLElement, bubbleText: HTMLElement,
   *          log: HTMLElement, onMessage: (text: string) => void}} opts
   */
  constructor({ form, input, bubble, bubbleText, log, onMessage }) {
    this.input = input;
    this.bubble = bubble;
    this.text = bubbleText;
    this.log = log;
    this.history = []; // [{role: 'user'|'bmo', text, emotion?}] — sent to the LLM
    this.timer = null;

    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const text = input.value.trim();
      if (!text) return;
      input.value = '';
      this.history.push({ role: 'user', text });
      this.#logEntry('user', text);
      onMessage(text);
    });
  }

  /** Show the "BMO is thinking" dots in the bubble. */
  thinking() {
    this.#stopTyping();
    this.text.textContent = '';
    this.bubble.classList.add('show', 'thinking');
  }

  /**
   * Start a BMO line that arrives in pieces. Text is revealed at typewriter pace
   * (speeding up when a backlog builds). onStart/onEnd bracket the visible typing.
   * With `gate`, nothing is revealed until that promise settles (e.g. the voice starts);
   * `charMs` sets a steady pace (no backlog speed-up) to roughly follow speech.
   * @returns {{ push(s: string): void, finish(final?: {text, emotion, tools?}): Promise<void>, cancel(): void }}
   */
  stream({ onStart, onEnd, gate, charMs } = {}) {
    this.#stopTyping();
    this.bubble.classList.remove('thinking');
    this.bubble.classList.add('show');
    this.text.textContent = '';
    const entry = this.#logEntry('bmo', '');

    let queue = '';
    let shown = '';
    let finished = false;
    let started = false;
    let ended = false;
    let complete = false; // finish() received the final text
    let resolveDone;
    const done = new Promise((r) => (resolveDone = r));
    let open = !gate;
    gate?.finally(() => { open = true; });

    const end = () => {
      if (ended) return;
      ended = true;
      clearInterval(this.timer);
      this.timer = null;
      if (started) onEnd?.();
      resolveDone();
    };

    const tick = () => {
      if (!open) return;
      if (queue.length) {
        if (!started) { started = true; onStart?.(); }
        const n = charMs ? 1 : 1 + Math.floor(queue.length / 40);
        shown += queue.slice(0, n);
        queue = queue.slice(n);
        this.text.textContent = shown;
        entry.text.textContent = shown;
        this.text.scrollTop = this.text.scrollHeight;
      } else if (finished) {
        end();
      }
    };
    this.timer = setInterval(tick, charMs || CHAR_MS);
    this.cancelCurrent = () => {
      if (!ended && !complete) entry.interrupted();
      queue = '';
      finished = true;
      end();
    };

    return {
      push: (s) => { queue += s; },
      finish: (final) => {
        finished = true;
        if (final) {
          complete = true;
          // tools: the tool calls and results behind this answer (tool mode), sent back with the history
          this.history.push({ role: 'bmo', text: final.text, emotion: final.emotion, ...(final.tools?.length ? { tools: final.tools } : {}) });
          entry.setEmotion(final.emotion);
          // If the stream's text drifted from the final parse, show the final one.
          if (!(shown + queue).startsWith(final.text) && !final.text.startsWith(shown + queue)) {
            queue = '';
            shown = final.text;
            this.text.textContent = shown;
            entry.text.textContent = shown;
          } else if (final.text.length > (shown + queue).length) {
            queue += final.text.slice((shown + queue).length);
          }
        }
        return done;
      },
      cancel: () => this.cancelCurrent?.(),
    };
  }

  /** Say a complete line (scripted lines, pokes, errors). */
  say(text, { emotion, ...opts } = {}) {
    const s = this.stream(opts);
    s.push(text);
    return s.finish({ text, emotion });
  }

  hideBubble() {
    this.bubble.classList.remove('show', 'thinking');
  }

  #stopTyping() {
    this.cancelCurrent?.();
    this.cancelCurrent = null;
  }

  #logEntry(role, text) {
    const li = document.createElement('li');
    li.className = `log-${role}`;
    const who = document.createElement('span');
    who.className = 'log-who';
    who.textContent = role === 'user' ? 'You' : 'BMO';
    const body = document.createElement('span');
    body.className = 'log-text';
    body.textContent = text;
    li.append(who, body);
    this.log.appendChild(li);
    this.log.scrollTop = this.log.scrollHeight;
    return {
      text: body,
      setEmotion: (e) => { if (e) who.textContent = `BMO · ${e}`; },
      interrupted: () => { li.classList.add('log-interrupted'); who.textContent = 'BMO · interrupted'; },
    };
  }
}
