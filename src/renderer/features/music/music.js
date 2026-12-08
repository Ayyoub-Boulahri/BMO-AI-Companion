// Music: play_music / stop_music / sing. The player bar + 8 visualizer bars at the bottom of the screen.
import { Player } from './player.js';

const BARS = 8;
const $ = (id) => document.getElementById(id);

/** @param {{ face, sfx, bmoSays, turn: () => number }} ctx */
export function createMusic({ face, sfx, bmoSays, turn }) {
  const screen = $('screen');
  const barsEl = $('bars');
  for (let i = 0; i < BARS; i++) barsEl.appendChild(document.createElement('i'));
  const levels = new Float32Array(BARS);
  let barsRaf = 0;

  const player = new Player({
    onChange: (track) => {
      $('player').hidden = !track;
      screen.classList.toggle('dancing', !!track);
      screen.classList.toggle('has-player', !!track);
      cancelAnimationFrame(barsRaf);
      if (!track) return;
      $('track-name').textContent = `${track.title}${track.artist ? ` · ${track.artist}` : ''}${track.source === 'deezer' ? ' (preview)' : ''}`;
      const draw = () => {
        player.bars(levels);
        barsEl.childNodes.forEach((b, i) => { b.style.transform = `scaleY(${Math.max(0.08, levels[i]).toFixed(3)})`; });
        barsRaf = requestAnimationFrame(draw);
      };
      draw();
    },
  });
  $('music-stop').addEventListener('click', (e) => { e.stopPropagation(); player.stop(); });

  async function play(query, t, finished) {
    let track = null;
    let failed = false;
    try {
      track = await window.bmo.music.find(query || 'any');
    } catch (err) {
      console.warn('[BMO] music search failed:', err.message);
      failed = true;
    }
    await finished; // let BMO finish talking first
    if (t !== turn()) return;
    if (!track) {
      sfx.play('error');
      return bmoSays(failed
        ? { emotion: 'sad', text: 'Oh no, BMO cannot reach the music place right now. Is the internet sleeping?' }
        : { emotion: 'confused', text: `BMO looked everywhere but could not find ${query}. Can you try another song?` });
    }
    if (!(await player.play(track))) {
      sfx.play('error');
      return bmoSays({ emotion: 'confused', text: 'Hmm, BMO speakers made a funny noise. That song will not play.' });
    }
    face.setEmotion('happy');
  }

  /** BMO's own little 8-bit song. */
  async function sing(t, finished) {
    await finished;
    if (t !== turn()) return;
    player.stop();
    face.setEmotion('love');
    screen.classList.add('dancing');
    const ms = sfx.play('song') || 4500;
    setTimeout(() => { if (!player.playing) screen.classList.remove('dancing'); }, ms);
  }

  function context() {
    const tr = player.track;
    return tr ? `Music playing now: "${tr.title}"${tr.artist ? ` by ${tr.artist}` : ''}.` : 'No music is playing.';
  }

  // Tool calling (see actions.js runTool): results for the model instead of BMO's own error lines.
  const tools = {
    async play_music({ query }) {
      let track = null;
      try {
        track = await window.bmo.music.find(String(query || 'any'));
      } catch (err) {
        return { ok: false, error: 'the music service is not answering (no internet?)' };
      }
      if (!track) return { ok: false, error: `no song found for "${query}"` };
      if (!(await player.play(track))) return { ok: false, error: 'the song would not play' };
      return {
        ok: true,
        playing: `${track.title}${track.artist ? ` by ${track.artist}` : ''}`,
        from: track.source === 'deezer' ? 'a 30 second preview from Deezer' : 'the friend\'s music folder',
      };
    },
    stop_music() {
      const was = player.playing;
      player.stop();
      return { ok: true, stopped: was ? 'the music' : 'nothing was playing' };
    },
    sing(_args, ctx) {
      ctx.later.push({ name: 'sing', arg: '' });
      return { ok: true, note: 'BMO plays its melody right after this reply: write a tiny cute song in the reply' };
    },
  };

  return { player, play, sing, context, tools };
}
