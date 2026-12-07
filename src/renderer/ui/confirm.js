// BMO asks a yes/no question: spoken, plus Yes/No buttons on the screen (#confirm).
// The friend answers by clicking or with their next message (answer(text)).
const YES_RE = /^\s*(yes|yeah|yep|yup|sure|ok|okay|do it|close it|go ahead|please do|please|y|oui|of course|absolutely)\b/i;
const NO_RE = /^\s*(no|nope|nah|don'?t|do not|cancel|stop|never ?mind|wait|n|non|leave it)\b/i;
const $ = (id) => document.getElementById(id);

export function createConfirm({ bmoSays }) {
  let pending = null; // { resolve } while BMO waits for a yes/no

  /** -> Promise<'yes' | 'no' | 'cancel'> (30s without an answer = 'no'; 'cancel' = the friend said something else) */
  function ask(question, short) {
    pending?.resolve('cancel');
    const bar = $('confirm');
    return new Promise((resolve) => {
      const done = (answer) => {
        if (pending?.resolve !== done) return;
        pending = null;
        clearTimeout(timer);
        bar.hidden = true;
        resolve(answer);
      };
      const timer = setTimeout(() => done('no'), 30000);
      pending = { resolve: done };
      $('confirm-text').textContent = short;
      $('confirm-yes').onclick = (e) => { e.stopPropagation(); done('yes'); };
      $('confirm-no').onclick = (e) => { e.stopPropagation(); done('no'); };
      bar.hidden = false;
      bmoSays({ emotion: 'curious', text: question });
    });
  }

  /** The friend's message while BMO waits: true if it was the answer. Anything else cancels the question. */
  function answer(text) {
    if (!pending) return false;
    if (YES_RE.test(text)) { pending.resolve('yes'); return true; }
    if (NO_RE.test(text)) { pending.resolve('no'); return true; }
    pending.resolve('cancel');
    return false;
  }

  return { ask, answer, get waiting() { return !!pending; } };
}
