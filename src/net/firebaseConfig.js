// Firebase Realtime Database 設定（aether-arcanum / asia-southeast1）
export const FIREBASE_CONFIG = {
  apiKey: 'AIzaSyCDzf1b34B_l5zcNH_i7_co7l7z2iTKw_s',
  authDomain: 'aether-arcanum.firebaseapp.com',
  databaseURL: 'https://aether-arcanum-default-rtdb.asia-southeast1.firebasedatabase.app',
  projectId: 'aether-arcanum',
  storageBucket: 'aether-arcanum.firebasestorage.app',
  messagingSenderId: '140862281006',
  appId: '1:140862281006:web:b05e48b21d8a7d657bd6bf',
};

export function isFirebaseConfigured(config = FIREBASE_CONFIG) {
  return Boolean(
    config &&
      typeof config.apiKey === 'string' &&
      config.apiKey.trim().length > 0 &&
      config.apiKey !== 'YOUR_API_KEY' &&
      typeof config.databaseURL === 'string' &&
      config.databaseURL.trim().length > 0
  );
}

// ロビー入室前のプレイヤー名を安全に正規化（制御文字・HTMLタグ除去・長さ制限）
export function sanitizePlayerName(rawName, fallback = 'MAGE') {
  if (typeof rawName !== 'string') return fallback;
  const cleaned = rawName
    .replace(/[\u0000-\u001F\u007F<>]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 14);
  return cleaned.length > 0 ? cleaned : fallback;
}