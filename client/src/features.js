// Optional features that can be switched on/off from Settings → Features.
export const FEATURES = [
  { key: 'prayer', icon: '🕌' },
  { key: 'credit_cards', icon: '💳' },
  { key: 'installments', icon: '🧾' },
  { key: 'merchants', icon: '🏪' },
  { key: 'subscriptions', icon: '🔁' },
  { key: 'statement_import', icon: '📥' },
  { key: 'sms', icon: '📩' },
  { key: 'voice', icon: '🎤' },
  { key: 'bill_split', icon: '🍕' },
  { key: 'forecast', icon: '🔮' },
  { key: 'unusual', icon: '📈' },
  { key: 'zakat', icon: '🌙' },
  { key: 'warranty', icon: '🛡️' },
];
export const feat = (settings, key) => ((settings || {}).features || {})[key] !== false;
