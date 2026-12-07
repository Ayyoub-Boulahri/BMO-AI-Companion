// What BMO can feel and do: the emotion and action tags the model may write (see prompt.js, parser.js).
// Shared: pure data, no Node or DOM.

export const LLM_EMOTIONS = [
  'happy', 'excited', 'confused', 'sad', 'sleepy', 'proud', 'scared', 'love', 'curious', 'dramatic',
];
// Actions BMO can trigger: name -> how the model should fill the value (null = no value).
export const ACTIONS = {
  play_music: 'what to play',
  stop_music: null,
  show_weather: 'city (optional)',
  set_timer: 'seconds',
  set_alarm: 'HH:MM',
  stop_timer: null,
  set_location: 'city',
  sing: null,
  // on the computer (src/main/features/pc)
  open: 'app, folder, website or file',
  search_web: 'what to search',
  take_note: 'the note',
  screenshot: 'app or window (optional)',
  volume: '0-100, up, down, mute or unmute',
  lock_screen: null,
  list_files: 'folder',
  read_notes: null,
  close_app: 'app',
  system_status: null,
  clipboard_read: null,
  clipboard_copy: 'text (optional)',
  look_up: 'question',
  create_folder: 'folder|name',
  create_file: 'folder|name|text (optional)',
  write_file: 'file|text',
  read_file: 'file',
  find_file: 'what',
};
