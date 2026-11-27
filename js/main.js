// Telas (entrada, sala de espera, mesa) e ligação entre interface, motor e rede.
//
// Modos:
//  - 'treino':  tudo local, sem internet.
//  - 'dono':    quem criou a sala. Roda o Motor e transmite a mesa para os outros.
//  - 'convidado': entrou numa sala. Só envia jogadas e desenha o que o dono manda.
(function () {
  const { NOME_COR, CORES, cartaValida, corteValido } = window.UnoJogo;
  const Motor = window.UnoMotor;
  const { conectar, gerarCodigo } = window.UnoRede;

  const MAX_JOGADORES = 5;
  const VOLUME_MUSICA = 0.12; // música de fundo baixinha (0 a 1)
  const TAM_FOTO = 96;    // lado da foto de perfil, em px
  const MAX_FOTO = 40000; // tamanho máximo aceito da foto (caracteres do data URL)
  const NOMES_BOTS = ['Bia', 'Léo', 'Davi', 'Nina', 'Caio'];
  const SIMBOLO = { pular: '⊘', inverter: '⇄', '+2': '+2', coringa: '✦', '+4': '+4' };
  const ORDEM_COR = [...CORES, 'coringa'];

  const $ = (s) => document.querySelector(s);

  const novoId = () =>
    (window.crypto && crypto.randomUUID) ? crypto.randomUUID() : Math.random().toString(36).slice(2) + Date.now().toString(36);

  // ---------- Estado ----------
  const eu = { id: novoId(), nome: '', foto: lerFotoSalva() };
  let modo = null;
  let conexao = null;
  let sala = null;        // { codigo, donoId, jogadores: [{id, nome, bot}], emJogo }
  let motor = null;       // só no dono / treino
  let visao = null;       // última foto da mesa
  let vistos = new Set(); // ids que já apareceram na presença (para detectar quem saiu)
  let timerEntrada = null;
  let cartaCoringa = null;
  let timerAviso = null;

  // ---------- Foto de perfil ----------
  // Fica no localStorage e vai junto com o jogador na sala (não na foto da mesa, que é enviada a cada jogada).
  function lerFotoSalva() {
    try { return fotoValida(localStorage.getItem('uno-foto')); } catch { return null; }
  }

  function fotoValida(f) {
    return typeof f === 'string' && f.startsWith('data:image/') && f.length <= MAX_FOTO ? f : null;
  }

  // Recorta o centro da imagem em quadrado e reduz para TAM_FOTO px (JPEG), para viajar leve pela sala.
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

  async function escolherFoto(arquivo) {
    if (!arquivo) return;
    try {
      const foto = fotoValida(await reduzirFoto(arquivo));
      if (!foto) throw new Error('Essa imagem não serve. Tente outra.');
      eu.foto = foto;
      try { localStorage.setItem('uno-foto', foto); } catch { /* sem armazenamento: vale só nesta visita */ }
      erroEntrada();
    } catch (e) {
      erroEntrada(e.message);
    }
    desenharPerfil();
  }

  function removerFoto() {
    eu.foto = null;
    try { localStorage.removeItem('uno-foto'); } catch { /* ignora */ }
    desenharPerfil();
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

  function fotoDe(id) {
    const j = sala && sala.jogadores.find((x) => x.id === id);
    return j ? j.foto || null : null;
  }

  function desenharPerfil() {
    preencherAvatar($('#btn-foto'), $('#nome').value.trim(), eu.foto);
    $('#btn-remover-foto').hidden = !eu.foto;
    $('#btn-escolher-foto').textContent = eu.foto ? 'Trocar foto' : 'Escolher foto';
  }

  // ---------- Música de fundo ----------
  // Toca em loop só enquanto a partida está rolando. O botão 🔊/🔇 da mesa liga e desliga (fica salvo).
  const musica = new Audio('audio/musica-fundo.webm');
  musica.loop = true;
  musica.volume = VOLUME_MUSICA;
  musica.preload = 'auto';
  let somLigado = true;
  try { somLigado = localStorage.getItem('uno-som') !== 'desligado'; } catch { /* ignora */ }

  function atualizarMusica() {
    const tocar = somLigado && !$('#mesa').hidden && visao && visao.vencedor === null;
    if (tocar && musica.paused) {
      // O navegador pode bloquear o som até a pessoa clicar na página; tenta de novo no próximo clique.
      musica.play().catch(() => {});
    } else if (!tocar && !musica.paused) {
      musica.pause();
    }
    $('#btn-som').textContent = somLigado ? '🔊' : '🔇';
    $('#btn-som').title = somLigado ? 'Desligar música' : 'Ligar música';
  }

  function alternarSom() {
    somLigado = !somLigado;
    try { localStorage.setItem('uno-som', somLigado ? 'ligado' : 'desligado'); } catch { /* ignora */ }
    atualizarMusica();
  }

  // ---------- Utilidades de tela ----------
  function mostrarTela(id) {
    for (const t of ['#entrada', '#lobby', '#mesa']) $(t).hidden = t !== id;
    if (id !== '#mesa') {
      $('#fim').hidden = true;
      $('#seletor-cor').hidden = true;
      $('#modal-zero').hidden = true;
      $('#espiar').hidden = true;
      cartaCoringa = null;
    }
    atualizarMusica();
  }

  function carregando(texto) {
    $('#carregando').hidden = !texto;
    if (texto) $('#carregando-texto').textContent = texto;
  }

  function avisar(msg) {
    const el = $('#aviso');
    el.textContent = msg;
    el.classList.add('visivel');
    clearTimeout(timerAviso);
    timerAviso = setTimeout(() => el.classList.remove('visivel'), 2200);
  }

  function erroEntrada(msg) {
    $('#erro-entrada').textContent = msg || '';
  }

  function lerNome() {
    const nome = $('#nome').value.replace(/\s+/g, ' ').trim().slice(0, 16);
    if (!nome) {
      erroEntrada('Digite seu nome primeiro.');
      $('#nome').focus();
      return null;
    }
    localStorage.setItem('uno-nome', nome);
    eu.nome = nome;
    return nome;
  }

  function nomeLivre(base, jogadores) {
    const usados = new Set(jogadores.map((j) => j.nome.toLowerCase()));
    if (!usados.has(base.toLowerCase())) return base;
    for (let n = 2; ; n++) if (!usados.has(`${base} ${n}`.toLowerCase())) return `${base} ${n}`;
  }

  // ---------- Entrada ----------
  async function criarSala() {
    erroEntrada();
    if (!lerNome()) return;
    const codigo = gerarCodigo();
    carregando('Criando sala…');
    try {
      conexao = await conectar(codigo, eu, { mensagem: aoMensagemDono, presenca: aoPresencaDono });
    } catch (e) {
      carregando();
      erroEntrada(e.message);
      return;
    }
    carregando();
    modo = 'dono';
    vistos = new Set();
    sala = { codigo, donoId: eu.id, jogadores: [{ id: eu.id, nome: eu.nome, bot: false, foto: eu.foto }], emJogo: false };
    publicarSala();
    mostrarTela('#lobby');
  }

  async function entrarSala() {
    erroEntrada();
    if (!lerNome()) return;
    const codigo = $('#codigo').value.toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (codigo.length !== 5) {
      erroEntrada('O código da sala tem 5 letras/números.');
      $('#codigo').focus();
      return;
    }
    carregando('Entrando na sala…');
    try {
      conexao = await conectar(codigo, eu, { mensagem: aoMensagemConvidado, presenca: aoPresencaConvidado });
    } catch (e) {
      carregando();
      erroEntrada(e.message);
      return;
    }
    modo = 'convidado';
    sala = null;
    vistos = new Set();
    conexao.enviar('entrar', { id: eu.id, nome: eu.nome, foto: eu.foto });
    clearTimeout(timerEntrada);
    timerEntrada = setTimeout(() => {
      if (!sala) {
        sairDeTudo();
        erroEntrada(`Sala ${codigo} não encontrada.`);
      }
    }, 6000);
  }

  function treinar() {
    erroEntrada();
    if (!lerNome()) return;
    modo = 'treino';
    conexao = null;
    sala = { codigo: null, donoId: eu.id, jogadores: [{ id: eu.id, nome: eu.nome, bot: false, foto: eu.foto }], emJogo: false };
    adicionarBot();
    mostrarTela('#lobby');
  }

  function sairDeTudo() {
    clearTimeout(timerEntrada);
    if (motor) motor.parar();
    if (conexao) {
      if (modo === 'dono') conexao.enviar('encerrar', {});
      conexao.sair();
    }
    conexao = null;
    motor = null;
    sala = null;
    visao = null;
    modo = null;
    carregando();
    mostrarTela('#entrada');
  }

  // ---------- Dono da sala ----------
  const souDono = () => modo === 'dono' || modo === 'treino';

  function publicarSala() {
    if (conexao && modo === 'dono') conexao.enviar('sala', sala);
    desenharLobby();
  }

  function adicionarBot() {
    if (!souDono() || sala.emJogo || sala.jogadores.length >= MAX_JOGADORES) return;
    const nomeBase = NOMES_BOTS.find((n) => !sala.jogadores.some((j) => j.nome === n)) || 'Bot';
    sala.jogadores.push({ id: 'bot-' + novoId(), nome: nomeLivre(nomeBase, sala.jogadores), bot: true });
    publicarSala();
  }

  function removerJogador(id) {
    if (!souDono() || sala.emJogo) return;
    sala.jogadores = sala.jogadores.filter((j) => j.id !== id);
    publicarSala();
  }

  function iniciarPartida() {
    if (!souDono() || sala.jogadores.length < 2) return;
    sala.emJogo = true;
    publicarSala();
    motor = new Motor(sala.jogadores, (estado) => {
      if (conexao) conexao.enviar('estado', estado);
      receberEstado(estado);
    });
    motor.iniciar();
  }

  function voltarAoLobby() {
    if (!souDono()) return;
    if (motor) motor.parar();
    motor = null;
    visao = null;
    // Quem saiu durante a partida e virou bot continua como bot na sala.
    sala.jogadores = sala.jogadores.filter((j) => j.bot || j.id === eu.id || vistos.has(j.id));
    sala.emJogo = false;
    publicarSala();
    mostrarTela('#lobby');
  }

  function aoMensagemDono(evento, dados) {
    if (evento === 'entrar') {
      const ja = sala.jogadores.find((j) => j.id === dados.id);
      if (ja) {
        publicarSala();
        if (motor) conexao.enviar('estado', motor.estado());
        return;
      }
      if (sala.emJogo) return conexao.enviar('recusado', { id: dados.id, motivo: 'A partida já começou nessa sala.' });
      if (sala.jogadores.length >= MAX_JOGADORES) return conexao.enviar('recusado', { id: dados.id, motivo: 'A sala está cheia.' });
      const nome = String(dados.nome || 'Jogador').slice(0, 16);
      sala.jogadores.push({ id: dados.id, nome: nomeLivre(nome, sala.jogadores), bot: false, foto: fotoValida(dados.foto) });
      vistos.add(dados.id);
      publicarSala();
      avisar(`${nome} entrou na sala.`);
    } else if (evento === 'acao' && motor) {
      motor.acao(dados.id, dados);
    }
  }

  function aoPresencaDono(ids) {
    if (!sala) return;
    ids.forEach((id) => vistos.add(id));
    const sairam = sala.jogadores.filter((j) => !j.bot && j.id !== eu.id && vistos.has(j.id) && !ids.includes(j.id));
    if (!sairam.length) return;
    for (const j of sairam) {
      vistos.delete(j.id);
      if (sala.emJogo && motor) {
        j.bot = true;
        motor.virarBot(j.id);
      } else {
        sala.jogadores = sala.jogadores.filter((x) => x.id !== j.id);
        avisar(`${j.nome} saiu da sala.`);
      }
    }
    publicarSala();
  }

  // ---------- Convidado ----------
  function aoMensagemConvidado(evento, dados) {
    if (evento === 'sala') {
      if (!dados.jogadores.some((j) => j.id === eu.id)) {
        if (sala) {
          sairDeTudo();
          avisar('Você foi removido da sala.');
        }
        return;
      }
      const primeiraVez = !sala;
      sala = dados;
      if (primeiraVez) {
        clearTimeout(timerEntrada);
        carregando();
      }
      if (!sala.emJogo) {
        visao = null;
        mostrarTela('#lobby');
      }
      desenharLobby();
    } else if (evento === 'recusado' && dados.id === eu.id) {
      sairDeTudo();
      erroEntrada(dados.motivo);
    } else if (evento === 'estado' && sala) {
      receberEstado(dados);
    } else if (evento === 'encerrar' && sala) {
      sairDeTudo();
      avisar('O dono encerrou a sala.');
    }
  }

  function aoPresencaConvidado(ids) {
    if (!sala) return;
    if (ids.includes(sala.donoId)) {
      vistos.add(sala.donoId);
    } else if (vistos.has(sala.donoId)) {
      sairDeTudo();
      avisar('O dono saiu e a sala foi encerrada.');
    }
  }

  // ---------- Sala de espera ----------
  function desenharLobby() {
    if (!sala) return;
    const dono = souDono();
    const online = modo !== 'treino';

    $('#lobby-rotulo').hidden = !online;
    $('#lobby-codigo').parentElement.hidden = !online;
    $('#lobby-dica').hidden = !online || !dono;
    $('#lobby-codigo').textContent = sala.codigo || '';
    $('#lobby-qtd').textContent = `(${sala.jogadores.length}/${MAX_JOGADORES})`;

    const lista = $('#lobby-jogadores');
    lista.innerHTML = '';
    for (const j of sala.jogadores) {
      const li = document.createElement('li');
      const nome = document.createElement('span');
      nome.className = 'nome';
      nome.textContent = j.nome;
      li.append(criarAvatar(j.nome, j.foto), nome);
      const selos = [];
      if (j.id === sala.donoId) selos.push('dono');
      if (j.id === eu.id) selos.push('você');
      if (j.bot) selos.push('bot');
      for (const s of selos) {
        const b = document.createElement('span');
        b.className = `selo selo-${s === 'você' ? 'voce' : s}`;
        b.textContent = s;
        li.appendChild(b);
      }
      if (dono && j.id !== eu.id && !sala.emJogo) {
        const x = document.createElement('button');
        x.className = 'remover';
        x.title = j.bot ? 'Remover bot' : 'Remover jogador';
        x.textContent = '×';
        x.addEventListener('click', () => removerJogador(j.id));
        li.appendChild(x);
      }
      lista.appendChild(li);
    }

    $('#lobby-dono').hidden = !dono;
    $('#lobby-espera').hidden = dono;
    $('#btn-add-bot').disabled = sala.jogadores.length >= MAX_JOGADORES;
    $('#btn-iniciar').disabled = sala.jogadores.length < 2;
    $('#btn-iniciar').textContent = sala.jogadores.length < 2 ? 'Precisa de pelo menos 2 jogadores' : 'Iniciar partida';
    $('#btn-sair-lobby').textContent = modo === 'treino' ? 'Voltar' : 'Sair da sala';
  }

  // ---------- Mesa ----------
  const podeJogar = (v, carta) => cartaValida(carta, v);

  function agir(acao) {
    if (modo === 'convidado') conexao.enviar('acao', { ...acao, id: eu.id });
    else if (motor) motor.acao(eu.id, acao);
  }

  function receberEstado(estado) {
    visao = estado;
    if ($('#mesa').hidden) mostrarTela('#mesa');
    desenharMesa();
  }

  function criarCarta(carta) {
    const el = document.createElement('div');
    if (!carta) {
      el.className = 'carta verso';
      return el;
    }
    const s = SIMBOLO[carta.valor] ?? carta.valor;
    el.className = `carta ${carta.cor}`;
    el.innerHTML = `<span class="canto sup">${s}</span><span class="centro">${s}</span><span class="canto inf">${s}</span>`;
    return el;
  }

  function ordenarMao(mao) {
    const valor = (v) => (/^\d$/.test(v) ? Number(v) : { pular: 10, inverter: 11, '+2': 12, coringa: 13, '+4': 14 }[v]);
    return [...mao].sort((a, b) => ORDEM_COR.indexOf(a.cor) - ORDEM_COR.indexOf(b.cor) || valor(a.valor) - valor(b.valor));
  }

  function desenharMesa() {
    const v = visao;
    if (!v) return;
    const n = v.jogadores.length;
    const euIdx = v.jogadores.findIndex((j) => j.id === eu.id);
    const minha = v.jogadores[euIdx];
    const terminou = v.vencedor !== null;
    const minhaVez = v.vez === euIdx && !terminou;

    $('#mesa-sala').textContent = sala && sala.codigo ? `Sala ${sala.codigo}` : 'Treino';

    // Oponentes na ordem em que jogam depois de mim
    const oponentes = $('#oponentes');
    oponentes.innerHTML = '';
    for (let k = 1; k < n; k++) {
      const i = (euIdx + k) % n;
      const j = v.jogadores[i];
      const box = document.createElement('div');
      box.className = 'oponente' + (v.vez === i && !terminou ? ' ativo' : '');
      const nome = document.createElement('div');
      nome.className = 'nome';
      nome.textContent = j.nome;
      if (j.mao.length === 1) {
        const selo = document.createElement('span');
        selo.className = 'selo-uno';
        selo.textContent = 'UNO!';
        nome.append(' ', selo);
      }
      const leque = document.createElement('div');
      leque.className = 'leque';
      for (let c = 0; c < Math.min(j.mao.length, 12); c++) leque.appendChild(criarCarta(null));
      const cont = document.createElement('div');
      cont.className = 'contagem';
      cont.textContent = `${j.mao.length} ${j.mao.length === 1 ? 'carta' : 'cartas'}`;
      box.append(criarAvatar(j.nome, fotoDe(j.id)), nome, leque, cont);
      oponentes.appendChild(box);
    }

    // Centro
    const descarte = $('#descarte');
    descarte.innerHTML = '';
    descarte.appendChild(criarCarta(v.topo));
    descarte.dataset.cor = v.corAtual;
    const indicador = $('#cor-atual');
    indicador.className = `indicador-cor ${v.corAtual}`;
    indicador.textContent = NOME_COR[v.corAtual];
    $('#direcao').textContent = v.direcao === 1 ? '↻' : '↺';
    $('#qtd-monte').textContent = v.monte;
    $('#monte').classList.toggle('clicavel', minhaVez && (!v.jaComprou || v.acumulado > 0));

    // Minha mão
    const mao = $('#mao');
    mao.innerHTML = '';
    // Sem dicas: todas as cartas aparecem iguais, o jogador decide sozinho.
    for (const carta of ordenarMao(minha.mao)) {
      const el = criarCarta(carta);
      el.addEventListener('click', () => clicarCarta(carta, el));
      mao.appendChild(el);
    }
    $('#area-jogador').classList.toggle('ativo', minhaVez);

    const possoCortar = minha.mao.some((c) => corteValido(c, v, euIdx));
    $('#btn-uno').disabled = !((minhaVez || possoCortar) && minha.mao.length === 2 && !minha.disseUno);
    $('#btn-uno').classList.toggle('gritado', minha.disseUno);
    $('#btn-passar').hidden = !(minhaVez && v.jaComprou);
    const sacar = minhaVez && v.acumulado > 0;
    $('#btn-sacar').hidden = !sacar;
    if (sacar) {
      $('#btn-sacar').textContent = `Pegar ${v.acumulado} cartas`;
      $('#btn-sacar').classList.toggle('unica', !minha.mao.some((c) => podeJogar(v, c)));
    }
    desenharZero(v, euIdx, minhaVez && v.zeroPendente);
    let status = '';
    if (!terminou && v.zeroPendente) status = minhaVez ? 'Escolha o efeito do 0.' : `${v.jogadores[v.vez].nome} está escolhendo o efeito do 0…`;
    else if (!terminou && !minhaVez) status = `Vez de ${v.jogadores[v.vez].nome}…`;
    else if (sacar) status = `+${v.acumulado} para você! Cubra com ${v.topo.valor === '+4' ? `+4 ou +2 ${NOME_COR[v.corAtual]}` : '+2 ou +4'}, ou pegue as cartas.`;
    else if (minhaVez) status = v.jaComprou ? 'Jogue a carta comprada ou passe a vez.' : 'Sua vez!';
    $('#status').textContent = status;
    // Quem joga depois do jogador da vez, no sentido atual.
    const prox = v.jogadores[(((v.vez + v.direcao) % n) + n) % n];
    $('#proximo').hidden = terminou;
    $('#proximo').textContent = `Próximo: ${prox.id === eu.id ? 'você' : prox.nome}`;

    // Histórico (mais recente em cima) + anúncios grandes do que ainda não foi mostrado
    const log = $('#log');
    log.innerHTML = '';
    for (const ev of [...v.eventos].reverse().slice(0, 5)) {
      const li = document.createElement('li');
      li.textContent = textoEvento(ev, v);
      log.appendChild(li);
    }
    anunciarNovos(v);

    if (terminou) mostrarFim(euIdx);
    else $('#fim').hidden = true;
    atualizarMusica();
  }

  // ---------- Efeito do 0 ----------
  function desenharZero(v, euIdx, mostrar) {
    $('#modal-zero').hidden = !mostrar;
    if (!mostrar) return;
    const lista = $('#zero-alvos');
    lista.innerHTML = '';
    const n = v.jogadores.length;
    for (let k = 1; k < n; k++) {
      const j = v.jogadores[(euIdx + k) % n];
      const li = document.createElement('li');
      const nome = document.createElement('span');
      nome.className = 'nome';
      nome.textContent = j.nome;
      const cont = document.createElement('span');
      cont.className = 'contagem';
      cont.textContent = `${j.mao.length} ${j.mao.length === 1 ? 'carta' : 'cartas'}`;
      const ver = document.createElement('button');
      ver.className = 'secundario';
      ver.textContent = 'Ver cartas';
      ver.addEventListener('click', () => escolherZero('ver', j));
      const trocar = document.createElement('button');
      trocar.textContent = 'Trocar mãos';
      trocar.addEventListener('click', () => escolherZero('trocar', j));
      li.append(nome, cont, ver, trocar);
      lista.appendChild(li);
    }
  }

  function escolherZero(opcao, alvo) {
    $('#modal-zero').hidden = true;
    if (opcao === 'ver') {
      $('#espiar-titulo').textContent = `Cartas de ${alvo.nome}`;
      const cartas = $('#espiar-cartas');
      cartas.innerHTML = '';
      for (const c of ordenarMao(alvo.mao)) cartas.appendChild(criarCarta(c));
      $('#espiar').hidden = false;
    }
    agir({ tipo: 'zero', opcao, alvo: alvo ? alvo.id : null });
  }

  // ---------- Anúncios ("Fulano pegou quatro cartas!") ----------
  const EXTENSO = ['nenhuma', 'uma', 'duas', 'três', 'quatro', 'cinco', 'seis', 'sete', 'oito', 'nove', 'dez'];
  const IMPORTANTES = new Set(['inicio', 'pular', 'inverter', 'mais2', 'coringa', 'mais4', 'uno', 'esqueceuUno', 'venceu', 'saiu', 'sacou', 'cortou', 'espiou', 'trocou']);
  let filaAnuncios = [];
  let anunciando = false;
  let ultimoSeq = 0;
  let ultimoJogo = null;

  function textoEvento(ev, v) {
    const nome = (id) => {
      if (id === eu.id) return 'Você';
      const j = v.jogadores.find((x) => x.id === id);
      return j ? j.nome : '?';
    };
    const cartas = (n) => `${EXTENSO[n] ?? n} ${n === 1 ? 'carta' : 'cartas'}`;
    const a = nome(ev.ator);
    const alvo = ev.alvo ? nome(ev.alvo) : '';
    const cor = ev.cor ? NOME_COR[ev.cor] : '';
    const nomeCarta = (c) => ({ pular: 'Pular', inverter: 'Inverter', coringa: 'Coringa' }[c.valor] || c.valor);
    switch (ev.tipo) {
      case 'inicio': return `${a} começa a partida!`;
      case 'jogou': return `${a} jogou ${nomeCarta(ev.carta)} ${cor}`;
      case 'pular': return ev.alvo === eu.id ? `${a} pulou a sua vez!` : `${a} pulou a vez de ${alvo}!`;
      case 'inverter': return ev.doisJogadores ? `${a} inverteu o jogo e joga de novo!` : `${a} inverteu o jogo!`;
      case 'mais2': return `${a} jogou +2: ${alvo} cobre ou pega ${cartas(ev.acumulado)}!`;
      case 'coringa': return `${a} jogou Coringa e escolheu ${cor}!`;
      case 'mais4': return `${a} jogou +4 e escolheu ${cor}: ${alvo} cobre ou pega ${cartas(ev.acumulado)}!`;
      case 'sacou': return `${a} pegou ${cartas(ev.qtd)} e perdeu a vez!`;
      case 'cortou': return `${a} cortou com ${nomeCarta(ev.carta)} ${cor}! ${alvo} perdeu a vez.`;
      case 'espiou': return ev.alvo === eu.id ? `${a} espiou as suas cartas!` : `${a} espiou as cartas de ${alvo}!`;
      case 'trocou': return ev.alvo === eu.id ? `${a} trocou de mão com você!` : `${a} trocou de mão com ${alvo}!`;
      case 'uno': return `${a} gritou UNO!`;
      case 'esqueceuUno': return `${a} esqueceu de gritar UNO e pegou ${cartas(ev.qtd)}!`;
      case 'comprou': return ev.qtd ? `${a} pegou ${cartas(ev.qtd)}` : `${a} tentou comprar, mas o monte acabou`;
      case 'passou': return `${a} passou a vez`;
      case 'venceu': return a === 'Você' ? 'Você venceu a partida!' : `${a} venceu a partida!`;
      case 'saiu': return `${ev.nome} saiu. Um bot assumiu as cartas.`;
      case 'reembaralhou': return 'O monte acabou e foi reembaralhado';
      default: return '';
    }
  }

  function anunciarNovos(v) {
    if (v.jogoId !== ultimoJogo) {
      ultimoJogo = v.jogoId;
      ultimoSeq = 0;
      filaAnuncios = [];
    }
    for (const ev of v.eventos) {
      if (ev.seq <= ultimoSeq) continue;
      ultimoSeq = ev.seq;
      if (ev.tipo === 'venceu') continue; // a tela de fim já mostra
      filaAnuncios.push({ texto: textoEvento(ev, v), importante: IMPORTANTES.has(ev.tipo), cor: ev.cor || null });
    }
    if (!anunciando) proximoAnuncio();
  }

  function proximoAnuncio() {
    const el = $('#anuncio');
    const item = filaAnuncios.shift();
    if (!item) {
      anunciando = false;
      el.classList.remove('visivel');
      return;
    }
    anunciando = true;
    el.textContent = item.texto;
    el.className = 'anuncio' + (item.importante ? ' importante' : '') + (item.cor ? ` cor-${item.cor}` : '');
    void el.offsetWidth; // reinicia a animação
    el.classList.add('visivel');
    // Com fila grande, os anúncios passam mais rápido para não atrasar o jogo.
    const base = item.importante ? 1900 : 1200;
    setTimeout(proximoAnuncio, filaAnuncios.length > 2 ? base / 2 : base);
  }

  function mostrarFim(euIdx) {
    const v = visao;
    const venci = v.vencedor === euIdx;
    $('#fim-titulo').textContent = venci ? '🎉 Você venceu!' : `${v.jogadores[v.vencedor].nome} venceu`;
    $('#fim-texto').textContent = venci
      ? 'Mandou bem! Quer mais uma?'
      : `Você terminou com ${v.jogadores[euIdx].mao.length} carta(s) na mão.`;
    $('#btn-de-novo').hidden = !souDono();
    $('#fim-espera').hidden = souDono();
    $('#fim').hidden = false;
  }

  // Jogada errada: a carta sobe em direção à mesa, treme e volta para a mão.
  function devolverCarta(el) {
    el.classList.remove('voltando');
    void el.offsetWidth; // reinicia a animação se clicar de novo
    el.classList.add('voltando');
    el.addEventListener('animationend', () => el.classList.remove('voltando'), { once: true });
  }

  function clicarCarta(carta, el) {
    const v = visao;
    const euIdx = v.jogadores.findIndex((j) => j.id === eu.id);
    if (v.vencedor !== null || cartaCoringa) return;
    if (v.zeroPendente) {
      avisar(v.vez === euIdx ? 'Escolha o efeito do 0.' : 'Espere a sua vez.');
      return;
    }
    if (v.vez !== euIdx) {
      if (corteValido(carta, v, euIdx)) agir({ tipo: 'jogar', cartaId: carta.id }); // corte!
      else avisar('Espere a sua vez.');
      return;
    }
    if (!podeJogar(v, carta)) {
      devolverCarta(el);
      avisar(
        v.jaComprou ? 'Depois de comprar, só dá para jogar a carta comprada.'
          : v.acumulado > 0 ? 'Cubra o +2/+4 ou pegue as cartas.'
            : 'Jogada inválida! A carta voltou para a mão.');
      return;
    }
    if (carta.cor === 'coringa') {
      cartaCoringa = carta;
      $('#seletor-cor').hidden = false;
      return;
    }
    agir({ tipo: 'jogar', cartaId: carta.id });
  }

  function escolherCor(cor) {
    if (!cartaCoringa) return;
    const carta = cartaCoringa;
    cartaCoringa = null;
    $('#seletor-cor').hidden = true;
    agir({ tipo: 'jogar', cartaId: carta.id, cor });
  }

  function comprar() {
    const v = visao;
    const euIdx = v.jogadores.findIndex((j) => j.id === eu.id);
    if (v.vencedor !== null || v.vez !== euIdx || cartaCoringa || v.zeroPendente) return;
    if (v.acumulado > 0) return agir({ tipo: 'sacar' });
    if (v.jaComprou) return;
    agir({ tipo: 'comprar' });
  }

  function confirmarSaida() {
    if (modo === 'treino') return true;
    return window.confirm(modo === 'dono' ? 'Sair vai encerrar a sala para todos. Sair mesmo?' : 'Sair da sala?');
  }

  // ---------- Ligações ----------
  $('#nome').value = localStorage.getItem('uno-nome') || '';
  $('#nome').addEventListener('input', desenharPerfil);
  $('#btn-foto').addEventListener('click', () => $('#input-foto').click());
  $('#btn-escolher-foto').addEventListener('click', () => $('#input-foto').click());
  $('#btn-remover-foto').addEventListener('click', removerFoto);
  $('#input-foto').addEventListener('change', (e) => {
    escolherFoto(e.target.files[0]);
    e.target.value = ''; // permite escolher a mesma foto de novo
  });
  desenharPerfil();
  $('#nome').addEventListener('keydown', (e) => { if (e.key === 'Enter') criarSala(); });
  $('#codigo').addEventListener('input', (e) => { e.target.value = e.target.value.toUpperCase(); });
  $('#codigo').addEventListener('keydown', (e) => { if (e.key === 'Enter') entrarSala(); });
  $('#btn-criar').addEventListener('click', criarSala);
  $('#btn-entrar').addEventListener('click', entrarSala);
  $('#btn-treino').addEventListener('click', treinar);

  $('#btn-copiar').addEventListener('click', async () => {
    try {
      await navigator.clipboard.writeText(sala.codigo);
      avisar('Código copiado!');
    } catch {
      avisar(`Código: ${sala.codigo}`);
    }
  });
  $('#btn-add-bot').addEventListener('click', adicionarBot);
  $('#btn-iniciar').addEventListener('click', iniciarPartida);
  $('#btn-sair-lobby').addEventListener('click', () => { if (confirmarSaida()) sairDeTudo(); });

  document.querySelectorAll('[data-cor]').forEach((b) =>
    b.addEventListener('click', () => escolherCor(b.dataset.cor)));
  $('#btn-cancelar-cor').addEventListener('click', () => {
    cartaCoringa = null;
    $('#seletor-cor').hidden = true;
  });
  $('#monte').addEventListener('click', comprar);
  $('#btn-uno').addEventListener('click', () => agir({ tipo: 'uno' }));
  $('#btn-passar').addEventListener('click', () => agir({ tipo: 'passar' }));
  $('#btn-sacar').addEventListener('click', comprar);
  $('#btn-zero-nada').addEventListener('click', () => escolherZero('nada', null));
  $('#btn-espiar-fechar').addEventListener('click', () => { $('#espiar').hidden = true; });
  $('#btn-de-novo').addEventListener('click', voltarAoLobby);
  $('#btn-sair-fim').addEventListener('click', () => { if (confirmarSaida()) sairDeTudo(); });
  $('#btn-sair-mesa').addEventListener('click', () => { if (confirmarSaida()) sairDeTudo(); });
  $('#btn-som').addEventListener('click', alternarSom);
  document.addEventListener('pointerdown', atualizarMusica); // destrava o som bloqueado pelo navegador

  window.addEventListener('beforeunload', () => {
    if (conexao && modo === 'dono') conexao.enviar('encerrar', {});
  });
})();
