// Nome e foto de perfil, compartilhados por todos os jogos da plataforma (ficam salvos no navegador).
(function () {
  const TAM_FOTO = 96;    // lado da foto, em px: viaja leve pelas salas online
  const MAX_FOTO = 40000; // tamanho máximo aceito da foto (caracteres do data URL)
  const CHAVE_NOME = 'uno-nome'; // chaves antigas do Uno, para quem já tinha salvo continuar com tudo
  const CHAVE_FOTO = 'uno-foto';

  const guardar = (chave, valor) => {
    try {
      if (valor) localStorage.setItem(chave, valor);
      else localStorage.removeItem(chave);
    } catch { /* sem armazenamento: vale só nesta visita */ }
  };
  const recuperar = (chave) => {
    try { return localStorage.getItem(chave); } catch { return null; }
  };

  function fotoValida(f) {
    return typeof f === 'string' && f.startsWith('data:image/') && f.length <= MAX_FOTO ? f : null;
  }

  // Recorta o centro da imagem em quadrado e reduz para TAM_FOTO px (JPEG).
  function reduzirFoto(arquivo) {
    return new Promise((resolver, rejeitar) => {
      const url = URL.createObjectURL(arquivo);
      const img = new Image();
      img.onload = () => {
        const lado = Math.min(img.naturalWidth, img.naturalHeight);
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = TAM_FOTO;
        canvas.getContext('2d').drawImage(
          img, (img.naturalWidth - lado) / 2, (img.naturalHeight - lado) / 2, lado, lado, 0, 0, TAM_FOTO, TAM_FOTO);
        URL.revokeObjectURL(url);
        resolver(canvas.toDataURL('image/jpeg', 0.8));
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        rejeitar(new Error('Não deu para abrir essa imagem.'));
      };
      img.src = url;
    });
  }

  // Quem não tem foto aparece com a inicial numa cor fixa pelo nome.
  function corDoNome(nome) {
    let h = 0;
    for (const ch of nome || '?') h = (h * 31 + ch.charCodeAt(0)) % 360;
    return `hsl(${h} 55% 42%)`;
  }

  function preencherAvatar(el, nome, foto) {
    el.innerHTML = '';
    el.style.setProperty('--fundo', corDoNome(nome));
    if (foto) {
      const img = document.createElement('img');
      img.src = foto;
      img.alt = '';
      el.appendChild(img);
    } else if (nome) {
      el.textContent = nome.trim().charAt(0).toUpperCase();
    }
    return el;
  }

  function criarAvatar(nome, foto) {
    const el = document.createElement('span');
    el.className = 'avatar';
    return preencherAvatar(el, nome, foto);
  }

  // Evita nomes repetidos na sala ("Ana", "Ana 2"...).
  function nomeLivre(base, jogadores) {
    const usados = new Set(jogadores.map((j) => j.nome.toLowerCase()));
    if (!usados.has(base.toLowerCase())) return base;
    for (let n = 2; ; n++) if (!usados.has(`${base} ${n}`.toLowerCase())) return `${base} ${n}`;
  }

  // Liga o bloco "Foto de perfil" + campo de nome da tela de entrada de um jogo.
  // Usa os ids padrão: #nome, #btn-foto, #btn-escolher-foto, #btn-remover-foto, #input-foto.
  // eu: objeto { nome, foto } do jogo, atualizado aqui. aoErro(msg) mostra (ou limpa) erros.
  function ligarEntrada(eu, aoErro) {
    const $ = (s) => document.querySelector(s);
    eu.foto = fotoValida(recuperar(CHAVE_FOTO));
    $('#nome').value = recuperar(CHAVE_NOME) || '';

    const desenhar = () => {
      preencherAvatar($('#btn-foto'), $('#nome').value.trim(), eu.foto);
      $('#btn-remover-foto').hidden = !eu.foto;
      $('#btn-escolher-foto').textContent = eu.foto ? 'Trocar foto' : 'Escolher foto';
    };

    const escolher = async (arquivo) => {
      if (!arquivo) return;
      try {
        const foto = fotoValida(await reduzirFoto(arquivo));
        if (!foto) throw new Error('Essa imagem não serve. Tente outra.');
        eu.foto = foto;
        guardar(CHAVE_FOTO, foto);
        aoErro('');
      } catch (e) {
        aoErro(e.message);
      }
      desenhar();
    };

    $('#nome').addEventListener('input', desenhar);
    $('#btn-foto').addEventListener('click', () => $('#input-foto').click());
    $('#btn-escolher-foto').addEventListener('click', () => $('#input-foto').click());
    $('#btn-remover-foto').addEventListener('click', () => {
      eu.foto = null;
      guardar(CHAVE_FOTO, null);
      desenhar();
    });
    $('#input-foto').addEventListener('change', (e) => {
      escolher(e.target.files[0]);
      e.target.value = ''; // permite escolher a mesma foto de novo
    });
    desenhar();
  }

  // Lê o nome digitado; devolve null (e mostra o erro) se estiver vazio.
  function lerNome(eu, aoErro) {
    const campo = document.querySelector('#nome');
    const nome = campo.value.replace(/\s+/g, ' ').trim().slice(0, 16);
    if (!nome) {
      aoErro('Digite seu nome primeiro.');
      campo.focus();
      return null;
    }
    guardar(CHAVE_NOME, nome);
    eu.nome = nome;
    return nome;
  }

  window.Perfil = { fotoValida, criarAvatar, preencherAvatar, nomeLivre, ligarEntrada, lerNome };
})();
