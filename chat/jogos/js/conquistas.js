// Conquistas nos jogos avulsos (substitui /js/achievements.js aqui): grava na mesma
// chave do site (luana_achievements), então o que ela ganhar aqui aparece no perfil
// do Início; mostra o mesmo aviso "conquista desbloqueada". Sem cartas bônus aqui.
import { haptic, HAPTIC } from '/js/haptic.js';

const LS = 'luana_achievements';
export const ACHIEVEMENTS = {
  'memory-master': { icon: '🧠', name: 'Memorizadora pro', desc: 'Completou o memory game' },
  'puzzle-master': { icon: '🧩', name: 'Montadora', desc: 'Montou a foto inteira' },
  beginning: { icon: '🌌', name: 'Início de tudo', desc: 'Acendeu todas as estrelas — e descobriu onde tudo começou' },
  'balloon-popper': { icon: '🎈', name: 'Estoura-tudo', desc: 'Estourou 20 balões de memória' },
};
const ler = () => { try { return new Set(JSON.parse(localStorage.getItem(LS) || '[]')); } catch { return new Set(); } };

export const onAllEggsUnlocked = () => {};
export const isUnlocked = (id) => ler().has(id);
export const unlockedCount = () => ler().size;
export const unlock = (id) => {
  const s = ler();
  if (s.has(id)) return false;
  s.add(id);
  try { localStorage.setItem(LS, JSON.stringify([...s])); } catch { /* nada */ }
  const a = ACHIEVEMENTS[id];
  if (a) {
    const t = document.createElement('div');
    t.className = 'achievement-toast';
    t.innerHTML = `<div class="achievement-icon">${a.icon}</div><div class="achievement-body"><div class="achievement-label">CONQUISTA DESBLOQUEADA</div><div class="achievement-name">${a.name}</div><div class="achievement-desc">${a.desc}</div></div>`;
    document.body.appendChild(t);
    requestAnimationFrame(() => t.classList.add('show'));
    setTimeout(() => { t.classList.remove('show'); setTimeout(() => t.remove(), 600); }, 3200);
    haptic(HAPTIC.achievement);
  }
  return true;
};
