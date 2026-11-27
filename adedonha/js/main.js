// Telas (entrada, sala de espera, papel, dedos, resultado, fim) e ligação entre interface, regras e rede.
// A sala funciona como a do UNO: de 2 a 5 jogadores, o dono adiciona bots, e quem sai vira bot.
//
// Modos:
//  - 'treino':    sozinho contra bots, tudo local.
//  - 'dono':      criou a sala. Roda o Jogo (regras.js), os bots e o relógio, e transmite o estado.
//  - 'convidado': entrou numa sala. Envia respostas/ações e desenha o que o dono manda.
(function () {
  const { Jogo, ALFABETO, conferir } = window.Adedonha;
  const { TEMAS, TEMAS_PADRAO } = window.AdedonhaPalavras;
  const { conectar, gerarCodigo } = window.Salas;
  const { criarAvatar, nomeLivre, fotoValida } = window.Perfil;

  const JOGO = 'adedonha';        // prefixo dos canais das salas
  const LIMITE_MINIMO = 2;
  const LIMITE_MAXIMO = 10;
  const LIMITE_PADRAO = 5;
  const QTD_TEMAS = 10;
  const NOMES_BOTS = ['Bia', 'Léo', 'Davi', 'Nina', 'Caio', 'Lia', 'Téo', 'Malu', 'Rafa', 'Juju'];
  const TEMPO_DEDOS = 20000;      // tempo para escolher os dedos
  const BOT_STOP = [60000, 100000]; // sem relógio: um bot grita STOP em algum momento desse intervalo
  const TEMPO_REVELAR = 3800;     // contagem dos dedos até a letra
  const ESPERA_COLETA = 1500;     // depois do STOP, tempo para chegarem as últimas respostas
  const ATRASO_ENVIO = 700;       // respostas parciais vão para o dono enquanto a pessoa digita

  const $ = (s) => document.querySelector(s);
  const novoId = () =>
    (window.crypto && crypto.randomUUID) ? crypto.randomUUID() : Math.random().toString(36).slice(2) + Date.now().toString(36);

  // ---------- Estado ----------
  const eu = { id: novoId(), nome: '', foto: null };
  let modo = null;
  let conexao = null;
  let sala = null;        // { codigo, donoId, jogadores: [{id, nome, bot, foto}], config, emJogo }
  let jogo = null;        // só no dono / treino
  let visao = null;       // último estado recebido
  let vistos = new Set();
  let timerEntrada = null;
  let timerAviso = null;
  let timerEnvio = null;
  let timersFase = [];    // relógios do dono para a fase atual
  let faseAgendada = null;
  let papelDesenhado = null;
  let coletaEnviada = null;
  let revelacaoMostrada = null;
  let fimFechado = false;

  const configPadrao = () => ({ temas: TEMAS_PADRAO.slice(), rodadas: 5 });
  const souDono = () => modo === 'dono' || modo === 'treino';

  // ---------- Utilidades ----------
  function mostrarTela(id) {
    for (const t of ['#entrada', '#lobby', '#partida']) $(t).hidden = t !== id;
    if (id !== '#partida') for (const m of ['#fim', '#modal-dedos', '#modal-resultado']) $(m).hidden = true;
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
    timerAviso = setTimeout(() => el.classList.remove('visivel'), 2400);
  }

  const erroEntrada = (msg) => { $('#erro-entrada').textContent = msg || ''; };
  const lerNome = () => window.Perfil.lerNome(eu, erroEntrada);

  function fotoDe(id) {
    const j = sala && sala.jogadores.find((x) => x.id === id);
    return j ? j.foto || null : null;
  }

  function nomeDe(id) {
    if (id === eu.id) return 'Você';
    const j = (visao && visao.jogadores.find((x) => x.id === id)) || (sala && sala.jogadores.find((x) => x.id === id));
    return j ? j.nome : '?';
  }

  // ---------- Entrada ----------
  async function criarSala() {
    erroEntrada();
    if (!lerNome()) return;
    const codigo = gerarCodigo();
    carregando('Criando sala…');
    try {
      conexao = await conectar(codigo, eu, { mensagem: aoMensagemDono, presenca: aoPresencaDono }, JOGO);
    } catch (e) {
      carregando();
      erroEntrada(e.message);
      return;
    }
    carregando();
    modo = 'dono';
    vistos = new Set();
    sala = { codigo, donoId: eu.id, jogadores: [{ id: eu.id, nome: eu.nome, bot: false, foto: eu.foto }], config: configPadrao(), emJogo: false, limite: LIMITE_PADRAO };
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
      conexao = await conectar(codigo, eu, { mensagem: aoMensagemConvidado, presenca: aoPresencaConvidado }, JOGO);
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
    sala = { codigo: null, donoId: eu.id, jogadores: [{ id: eu.id, nome: eu.nome, bot: false, foto: eu.foto }], config: configPadrao(), emJogo: false, limite: LIMITE_PADRAO };
    adicionarBot();
    mostrarTela('#lobby');
  }

  function limparTimersFase() {
    timersFase.forEach(clearTimeout);
    timersFase = [];
    faseAgendada = null;
  }

  function sairDeTudo() {
    clearTimeout(timerEntrada);
    clearTimeout(timerEnvio);
    limparTimersFase();
    if (conexao) {
      if (modo === 'dono') conexao.enviar('encerrar', {});
      conexao.sair();
    }
    conexao = null;
    jogo = null;
    sala = null;
    visao = null;
    modo = null;
    papelDesenhado = null;
    carregando();
    mostrarTela('#entrada');
  }

  // ---------- Dono da sala ----------
  function publicarSala() {
    if (conexao && modo === 'dono') conexao.enviar('sala', sala);
    desenharLobby();
  }

  function adicionarBot() {
    if (!souDono() || sala.emJogo || sala.jogadores.length >= limite()) return;
    const nomeBase = NOMES_BOTS.find((n) => !sala.jogadores.some((j) => j.nome === n)) || 'Bot';
    sala.jogadores.push({ id: 'bot-' + novoId(), nome: nomeLivre(nomeBase, sala.jogadores), bot: true, foto: null });
    publicarSala();
  }

  function removerJogador(id) {
    if (!souDono() || sala.emJogo) return;
    sala.jogadores = sala.jogadores.filter((j) => j.id !== id);
    publicarSala();
  }

  function transmitir() {
    const estado = jogo.estado();
    if (conexao) conexao.enviar('estado', estado);
    receberEstado(estado);
    agendarFase(estado);
  }

  // Relógios do dono: um conjunto por fase (não reinicia a cada atualização da mesma fase).
  function agendarFase(estado) {
    const chave = `${estado.rodada}|${estado.fase}`;
    if (chave === faseAgendada) return;
    limparTimersFase();
    faseAgendada = chave;
    const depois = (ms, fn) => timersFase.push(setTimeout(() => { if (jogo && fn()) transmitir(); }, ms));

    switch (estado.fase) {
      case 'dedos':
        depois(TEMPO_DEDOS, () => jogo.dedosEsgotado());
        break;
      case 'revelando':
        depois(TEMPO_REVELAR, () => jogo.comecarEscrita());
        break;
      case 'jogando': {
        // Não tem relógio: a rodada só acaba no STOP. Um bot também pode gritar.
        const bots = jogo.botsQuePodemStop();
        if (bots.length) {
          const ms = BOT_STOP[0] + Math.random() * (BOT_STOP[1] - BOT_STOP[0]);
          const bot = bots[Math.floor(Math.random() * bots.length)];
          depois(ms, () => jogo.stop(bot));
        }
        break;
      }
      case 'coletando':
        depois(ESPERA_COLETA, () => jogo.fecharRodada());
        break;
      default:
    }
  }

  function iniciarPartida() {
    if (!souDono() || sala.jogadores.length < 2 || sala.config.temas.length !== QTD_TEMAS) return;
    sala.emJogo = true;
    publicarSala();
    jogo = new Jogo(sala.jogadores, sala.config);
    jogo.iniciarRodada();
    transmitir();
  }

  function voltarAoLobby() {
    if (!souDono()) return;
    limparTimersFase();
    jogo = null;
    visao = null;
    papelDesenhado = null;
    // Quem saiu durante a partida e virou bot continua como bot na sala.
    sala.jogadores = sala.jogadores.filter((j) => j.bot || j.id === eu.id || vistos.has(j.id));
    sala.emJogo = false;
    publicarSala();
    mostrarTela('#lobby');
  }

  // Ações de qualquer jogador (inclusive do próprio dono) chegam aqui.
  function acaoDe(id, a) {
    if (!jogo) return;
    switch (a.tipo) {
      case 'dedos':
        if (jogo.escolherDedos(id, a.n)) transmitir();
        break;
      case 'respostas':
        jogo.receberRespostas(id, a.respostas); // não muda nada na tela de ninguém
        break;
      case 'stop':
        if (jogo.stop(id, a.respostas)) transmitir();
        break;
      case 'pronto':
        if (jogo.marcarPronto(id)) transmitir();
        break;
      case 'votar':
        if (jogo.votar(id, a.alvo, a.tema)) transmitir();
        break;
      default:
    }
  }

  function aoMensagemDono(evento, dados) {
    if (evento === 'entrar') {
      const ja = sala.jogadores.find((j) => j.id === dados.id);
      if (ja) {
        publicarSala();
        if (jogo) conexao.enviar('estado', jogo.estado());
        return;
      }
      if (sala.emJogo) return conexao.enviar('recusado', { id: dados.id, motivo: 'A partida já começou nessa sala.' });
      if (sala.jogadores.length >= limite()) return conexao.enviar('recusado', { id: dados.id, motivo: 'A sala está cheia.' });
      const nome = String(dados.nome || 'Jogador').slice(0, 16);
      sala.jogadores.push({ id: dados.id, nome: nomeLivre(nome, sala.jogadores), bot: false, foto: fotoValida(dados.foto) });
      vistos.add(dados.id);
      publicarSala();
      avisar(`${nome} entrou na sala.`);
    } else if (evento === 'acao') {
      acaoDe(dados.id, dados);
    }
  }

  function aoPresencaDono(ids) {
    if (!sala) return;
    ids.forEach((id) => vistos.add(id));
    const sairam = sala.jogadores.filter((j) => !j.bot && j.id !== eu.id && vistos.has(j.id) && !ids.includes(j.id));
    if (!sairam.length) return;
    for (const j of sairam) {
      vistos.delete(j.id);
      if (sala.emJogo && jogo) {
        j.bot = true;
        jogo.virarBot(j.id);
        avisar(`${j.nome} saiu. Um bot assumiu o papel.`);
      } else {
        sala.jogadores = sala.jogadores.filter((x) => x.id !== j.id);
        avisar(`${j.nome} saiu da sala.`);
      }
    }
    publicarSala();
    if (jogo) transmitir();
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
        papelDesenhado = null;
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
  // Limite de jogadores da sala: o dono escolhe de LIMITE_MINIMO a LIMITE_MAXIMO (nunca menos do que já tem na sala).
  const limite = () => (sala && sala.limite) || LIMITE_PADRAO;

  function desenharLimite(dono) {
    const sel = $('#cfg-limite');
    sel.innerHTML = '';
    const minimo = Math.max(LIMITE_MINIMO, sala.jogadores.length);
    for (let n = LIMITE_MINIMO; n <= LIMITE_MAXIMO; n++) {
      const op = document.createElement('option');
      op.value = String(n);
      op.textContent = `${n} jogadores`;
      op.disabled = n < minimo;
      sel.appendChild(op);
    }
    sel.value = String(limite());
    sel.disabled = !dono || sala.emJogo;
  }

  function mudarLimite() {
    if (!souDono() || sala.emJogo) return;
    const n = Number($('#cfg-limite').value);
    if (n >= Math.max(LIMITE_MINIMO, sala.jogadores.length) && n <= LIMITE_MAXIMO) sala.limite = n;
    publicarSala();
  }

  function desenharLobby() {
    if (!sala) return;
    const dono = souDono();
    const online = modo !== 'treino';

    $('#lobby-rotulo').hidden = !online;
    $('#lobby-codigo').parentElement.hidden = !online;
    $('#lobby-dica').hidden = !online || !dono;
    $('#lobby-codigo').textContent = sala.codigo || '';
    $('#lobby-qtd').textContent = `(${sala.jogadores.length}/${limite()})`;
    desenharLimite(dono);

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

    // Temas: o dono escolhe exatamente 10; os outros só veem.
    const cfg = sala.config;
    const box = $('#temas');
    box.innerHTML = '';
    box.classList.toggle('travado', !dono);
    const cheio = cfg.temas.length >= QTD_TEMAS;
    for (const tema of TEMAS) {
      const marcado = cfg.temas.includes(tema);
      if (!dono && !marcado) continue;
      const b = document.createElement('button');
      b.type = 'button';
      b.className = marcado ? 'marcado' : '';
      b.textContent = tema;
      b.disabled = !dono || (!marcado && cheio);
      if (dono) b.addEventListener('click', () => alternarTema(tema));
      box.appendChild(b);
    }
    $('#qtd-temas').textContent = dono ? `(${cfg.temas.length}/${QTD_TEMAS} escolhidos)` : `(${cfg.temas.length})`;

    $('#cfg-rodadas').value = String(cfg.rodadas);
    $('#cfg-rodadas').disabled = !dono;

    $('#lobby-dono').hidden = !dono;
    $('#lobby-espera').hidden = dono;
    $('#btn-add-bot').disabled = sala.jogadores.length >= limite();
    let motivo = '';
    if (sala.jogadores.length < 2) motivo = 'Precisa de pelo menos 2 jogadores';
    else if (cfg.temas.length !== QTD_TEMAS) motivo = `Escolha ${QTD_TEMAS} temas`;
    $('#btn-iniciar').disabled = !!motivo;
    $('#btn-iniciar').textContent = motivo || 'Iniciar partida';
    $('#btn-sair-lobby').textContent = modo === 'treino' ? 'Voltar' : 'Sair da sala';
  }

  function alternarTema(tema) {
    if (!souDono() || sala.emJogo) return;
    const atuais = sala.config.temas;
    if (atuais.includes(tema)) sala.config.temas = atuais.filter((t) => t !== tema);
    else if (atuais.length < QTD_TEMAS) sala.config.temas = TEMAS.filter((t) => t === tema || atuais.includes(t));
    publicarSala();
  }

  function mudarConfig() {
    if (!souDono() || sala.emJogo) return;
    sala.config.rodadas = Number($('#cfg-rodadas').value);
    publicarSala();
  }

  // ---------- Partida ----------
  function agir(acao) {
    if (modo === 'convidado') conexao.enviar('acao', { ...acao, id: eu.id });
    else acaoDe(eu.id, acao);
  }

  function minhasRespostas() {
    const r = {};
    document.querySelectorAll('#papel input[data-tema]').forEach((inp) => { r[inp.dataset.tema] = inp.value; });
    return r;
  }

  function receberEstado(estado) {
    visao = estado;
    if (estado.fase !== 'fim') fimFechado = false; // "Ver meu papel" fecha o placar final só até a próxima partida
    if ($('#partida').hidden) mostrarTela('#partida');
    desenharPartida();
  }

  function desenharPartida() {
    const v = visao;
    if (!v) return;
    $('#partida-sala').textContent = sala && sala.codigo ? `Sala ${sala.codigo}` : 'Treino';
    $('#partida-rodada').textContent = `Rodada ${v.rodada} de ${v.totalRodadas}`;

    desenharColegas(v);
    desenharPapel(v);

    const letraVisivel = v.fase !== 'dedos' && v.letra;
    const el = $('#letra');
    if (el.textContent !== (letraVisivel ? v.letra : '?')) {
      el.textContent = letraVisivel ? v.letra : '?';
      if (letraVisivel) {
        el.classList.remove('revelada');
        void el.offsetWidth;
        el.classList.add('revelada');
      }
    }

    let situacao = '';
    if (v.fase === 'dedos') situacao = 'Escolham os dedos para sortear a letra…';
    else if (v.fase === 'revelando') situacao = `A letra é ${v.letra}!`;
    else if (v.fase === 'jogando') situacao = 'Preencha a linha e aperte STOP!';
    else if (v.fase === 'coletando') situacao = v.stopPor === eu.id ? 'Você gritou STOP!' : `STOP! de ${nomeDe(v.stopPor)}`;
    else if (v.fase === 'resultado') situacao = 'Pontos da rodada somados!';
    else if (v.fase === 'fim') situacao = 'Fim de jogo!';
    $('#situacao').textContent = situacao;
    $('#btn-stop').hidden = v.fase !== 'jogando' && v.fase !== 'coletando';
    $('#btn-stop').disabled = v.fase !== 'jogando';

    // Depois do STOP, manda as respostas finais na hora.
    const chave = `${v.rodada}`;
    if (v.fase === 'coletando' && coletaEnviada !== chave) {
      coletaEnviada = chave;
      clearTimeout(timerEnvio);
      agir({ tipo: 'respostas', respostas: minhasRespostas() });
      if (v.stopPor && v.stopPor !== eu.id) avisar(`STOP! ${nomeDe(v.stopPor)} terminou primeiro.`);
    }

    desenharDedos(v);
    desenharResultado(v);

    if (v.fase === 'fim' && !fimFechado) mostrarFim(v);
    else $('#fim').hidden = true;
  }

  // Papéis dos colegas, virados de costas (como as cartas dos adversários no UNO).
  function desenharColegas(v) {
    const box = $('#colegas');
    box.innerHTML = '';
    const n = v.jogadores.length;
    const euIdx = v.jogadores.findIndex((j) => j.id === eu.id);
    for (let k = 1; k < n; k++) {
      const j = v.jogadores[(euIdx + k) % n];
      const div = document.createElement('div');
      div.className = 'colega' + (v.fase === 'jogando' ? ' escrevendo' : '') + (v.stopPor === j.id && v.fase !== 'dedos' ? ' parou' : '');
      const nome = document.createElement('div');
      nome.className = 'nome';
      nome.textContent = j.nome;
      const verso = document.createElement('div');
      verso.className = 'papel-verso';
      const status = document.createElement('div');
      status.className = 'status';
      if (v.fase === 'dedos') status.textContent = v.escolheram.includes(j.id) ? '✓ escolheu' : 'escolhendo…';
      else if (v.fase === 'jogando') status.textContent = 'escrevendo…';
      else if (v.stopPor === j.id && v.fase !== 'resultado') status.textContent = 'STOP!';
      const pontos = document.createElement('div');
      pontos.className = 'pontos';
      pontos.textContent = `${v.pontos[j.id] || 0} pts`;
      div.append(criarAvatar(j.nome, fotoDe(j.id)), nome, verso, status, pontos);
      box.appendChild(div);
    }
  }

  // Meu papel: linha de temas em cima, coluna Total no fim, uma linha por rodada.
  function desenharPapel(v) {
    const minhas = v.linhas[eu.id] || [];
    const emAndamento = ['dedos', 'revelando', 'jogando', 'coletando'].includes(v.fase);
    const chave = `${v.totalRodadas}|${v.rodada}|${minhas.length}|${emAndamento}`;
    if (chave !== papelDesenhado) {
      papelDesenhado = chave;
      montarPapel(v, minhas, emAndamento);
    }
    // Atualiza só o que muda sem perder o que está sendo digitado.
    const atual = $('#papel tr.atual');
    if (atual) {
      atual.querySelector('.col-letra').textContent = v.fase !== 'dedos' && v.letra ? v.letra : '?';
      atual.querySelectorAll('input').forEach((inp) => {
        const antes = inp.disabled;
        inp.disabled = v.fase !== 'jogando';
        if (antes && !inp.disabled) marcarCampo(inp, v.letra);
      });
      const primeiro = atual.querySelector('input');
      if (v.fase === 'jogando' && primeiro && !atual.contains(document.activeElement)) primeiro.focus();
    }
  }

  function montarPapel(v, minhas, emAndamento) {
    const tabela = $('#papel');
    tabela.innerHTML = '';

    const thead = document.createElement('thead');
    const cab = document.createElement('tr');
    const th = (texto, classe) => {
      const c = document.createElement('th');
      c.textContent = texto;
      if (classe) c.className = classe;
      return c;
    };
    cab.appendChild(th('Letra', 'col-letra'));
    for (const t of v.temas) cab.appendChild(th(t));
    cab.appendChild(th('Total', 'col-total'));
    thead.appendChild(cab);
    tabela.appendChild(thead);

    const tbody = document.createElement('tbody');
    for (let i = 0; i < v.totalRodadas; i++) {
      const tr = document.createElement('tr');
      const td = (classe) => {
        const c = document.createElement('td');
        if (classe) c.className = classe;
        tr.appendChild(c);
        return c;
      };
      const linha = minhas[i];
      if (linha) {
        // Rodada já conferida
        td('col-letra').textContent = linha.letra;
        for (const t of v.temas) {
          const d = linha.celulas[t];
          const cel = document.createElement('div');
          cel.className = `celula ${d.status}`;
          cel.textContent = d.texto;
          cel.title = { anulada: 'Os jogadores votaram que não vale', letra: 'Começa com outra letra', repetida: 'Igual à de um colega', unica: 'Só você escreveu', vazia: 'Em branco' }[d.status];
          if (d.status !== 'vazia') {
            const pts = document.createElement('span');
            pts.className = 'pts';
            pts.textContent = d.pontos ? `+${d.pontos}` : '0';
            cel.appendChild(pts);
          }
          td().appendChild(cel);
        }
        td('col-total').textContent = linha.total;
      } else if (emAndamento && i === v.rodada - 1) {
        // Linha desta rodada: campos para digitar
        tr.className = 'atual';
        td('col-letra').textContent = v.fase !== 'dedos' && v.letra ? v.letra : '?';
        v.temas.forEach((t, k) => {
          const inp = document.createElement('input');
          inp.dataset.tema = t;
          inp.maxLength = 40;
          inp.disabled = v.fase !== 'jogando';
          inp.setAttribute('aria-label', t);
          inp.addEventListener('input', () => {
            marcarCampo(inp, visao.letra);
            clearTimeout(timerEnvio);
            timerEnvio = setTimeout(() => agir({ tipo: 'respostas', respostas: minhasRespostas() }), ATRASO_ENVIO);
          });
          // Enter vai para o próximo tema; no último, tenta o STOP.
          inp.addEventListener('keydown', (e) => {
            if (e.key !== 'Enter') return;
            e.preventDefault();
            const prox = tr.querySelectorAll('input')[k + 1];
            if (prox) prox.focus();
            else gritarStop();
          });
          td().appendChild(inp);
        });
        td('col-total').textContent = '—';
      } else {
        tr.className = 'futura';
        td('col-letra');
        v.temas.forEach(() => td());
        td('col-total');
      }
      tbody.appendChild(tr);
    }
    tabela.appendChild(tbody);

    const tfoot = document.createElement('tfoot');
    const rodape = document.createElement('tr');
    const tdTexto = document.createElement('td');
    tdTexto.colSpan = v.temas.length + 1;
    tdTexto.textContent = 'Total geral';
    const tdTotal = document.createElement('td');
    tdTotal.className = 'col-total';
    tdTotal.textContent = v.pontos[eu.id] || 0;
    rodape.append(tdTexto, tdTotal);
    tfoot.appendChild(rodape);
    tabela.appendChild(tfoot);
  }

  // Vermelho só quando a palavra começa com outra letra. Se é do tema, quem decide são os jogadores no voto.
  function marcarCampo(inp, letra) {
    const status = letra ? conferir(inp.value, letra) : 'vazia';
    inp.classList.toggle('invalida', status === 'letra');
    inp.title = status === 'letra' ? `Precisa começar com ${letra}` : '';
  }

  function gritarStop() {
    if (!visao || visao.fase !== 'jogando') return;
    // Não precisa preencher tudo: o que ficar em branco vale 0.
    clearTimeout(timerEnvio);
    agir({ tipo: 'stop', respostas: minhasRespostas() });
  }

  // ---------- Placa dos dedos ----------
  function desenharDedos(v) {
    const modal = $('#modal-dedos');
    if (v.fase !== 'dedos' && v.fase !== 'revelando') {
      modal.hidden = true;
      return;
    }
    modal.hidden = false;
    $('#dedos-escolha').hidden = v.fase !== 'dedos';
    $('#dedos-revelacao').hidden = v.fase !== 'revelando';

    if (v.fase === 'dedos') {
      const jaEscolhi = v.escolheram.includes(eu.id);
      const placa = $('#placa');
      if (!jaEscolhi) delete placa.dataset.escolha;
      placa.innerHTML = '';
      for (let n = 1; n <= 5; n++) {
        const b = document.createElement('button');
        b.type = 'button';
        b.innerHTML = `${n}<small>✋</small>`;
        b.disabled = jaEscolhi;
        if (jaEscolhi && placa.dataset.escolha === String(n)) b.classList.add('escolhido');
        b.addEventListener('click', () => {
          placa.dataset.escolha = String(n);
          agir({ tipo: 'dedos', n });
        });
        placa.appendChild(b);
      }
      const faltam = v.jogadores.filter((j) => !v.escolheram.includes(j.id)).map((j) => nomeDe(j.id));
      $('#dedos-espera').textContent = jaEscolhi ? `Aguardando: ${faltam.join(', ')}…` : 'Escolha de 1 a 5.';
      return;
    }

    // Revelação: os dedos de cada um, a soma e a contagem até a letra.
    const chave = `${v.rodada}`;
    if (revelacaoMostrada === chave) return;
    revelacaoMostrada = chave;
    const maos = $('#maos');
    maos.innerHTML = '';
    for (const j of v.jogadores) {
      const div = document.createElement('div');
      div.className = 'mao-jogador';
      const n = document.createElement('span');
      n.className = 'n';
      n.textContent = v.dedos[j.id];
      const nome = document.createElement('span');
      nome.textContent = nomeDe(j.id);
      div.append(criarAvatar(j.nome, fotoDe(j.id)), n, nome);
      maos.appendChild(div);
    }
    const contagem = $('#contagem');
    const passo = Math.min(110, 2200 / v.soma);
    let i = 0;
    const contar = setInterval(() => {
      i++;
      contagem.textContent = `${i} = ${ALFABETO[(i - 1) % ALFABETO.length]}`;
      if (i >= v.soma) {
        clearInterval(contar);
        contagem.innerHTML = '';
        contagem.append(`Soma ${v.soma} = `);
        const l = document.createElement('span');
        l.className = 'letra-final';
        l.textContent = v.letra;
        contagem.appendChild(l);
      }
    }, passo);
  }

  // ---------- Conferência da rodada ----------
  // Tabela com as respostas de todos: verde = só um escreveu (10), amarelo = iguais (5), vermelho = não vale, cinza = em branco.
  // Clicar numa resposta de outro jogador vota que ela não vale (clicar de novo desfaz); a maioria anula.
  const DESCRICAO = { unica: 'só um escreveu', repetida: 'igual à de alguém', vazia: 'em branco', letra: 'começa com outra letra', anulada: 'anulada pelos votos' };

  function desenharResultado(v) {
    const modal = $('#modal-resultado');
    if (v.fase !== 'resultado' || !v.resultado) {
      modal.hidden = true;
      return;
    }
    modal.hidden = false;
    const r = v.resultado;
    $('#resultado-titulo').textContent = `Rodada ${r.rodada} de ${v.totalRodadas}: letra ${r.letra}`;
    $('#resultado-sub').textContent = r.stopPor ? `${nomeDe(r.stopPor)} gritou STOP!` : '';

    const tabela = $('#conferencia');
    tabela.innerHTML = '';
    const cab = document.createElement('tr');
    for (const t of ['Jogador', ...v.temas, 'Rodada', 'Total']) {
      const th = document.createElement('th');
      th.textContent = t;
      cab.appendChild(th);
    }
    const thead = document.createElement('thead');
    thead.appendChild(cab);
    tabela.appendChild(thead);

    // Eu primeiro, depois os outros na ordem da mesa.
    const euIdx = v.jogadores.findIndex((j) => j.id === eu.id);
    const ordem = v.jogadores.map((_, k) => v.jogadores[(euIdx + k) % v.jogadores.length]);
    const tbody = document.createElement('tbody');
    for (const j of ordem) {
      const tr = document.createElement('tr');
      if (j.id === eu.id) tr.className = 'eu';
      const nome = document.createElement('td');
      nome.className = 'jogador';
      nome.append(criarAvatar(j.nome, fotoDe(j.id)), nomeDe(j.id));
      tr.appendChild(nome);
      const eleitores = v.jogadores.filter((x) => !x.bot && x.id !== j.id).length;
      const possoVotar = j.id !== eu.id && !(v.jogadores.find((x) => x.id === eu.id) || {}).bot;
      for (const t of v.temas) {
        const d = (r.detalhe[j.id] || {})[t] || { texto: '', status: 'vazia', pontos: 0 };
        const votos = v.votos[`${j.id}|${t}`] || [];
        const td = document.createElement('td');
        td.className = `resp-c ${d.status}`;
        td.title = DESCRICAO[d.status];
        td.textContent = d.status === 'vazia' ? '—' : d.texto;
        if (d.status !== 'vazia') {
          const pts = document.createElement('small');
          pts.textContent = d.pontos ? `+${d.pontos}` : (d.status === 'letra' ? 'outra letra' : 'não vale');
          td.appendChild(pts);
        }
        // Votos contra esta resposta
        if (votos.length && eleitores) {
          const n = document.createElement('span');
          n.className = 'votos';
          n.textContent = `✗ ${votos.length}/${eleitores}`;
          td.appendChild(n);
        }
        const votavel = d.status !== 'vazia' && d.status !== 'letra';
        if (possoVotar && votavel) {
          td.classList.add('votavel');
          if (votos.includes(eu.id)) td.classList.add('meu-voto');
          td.title = votos.includes(eu.id) ? 'Você votou que não vale (clique para desfazer)' : 'Clique para votar que não vale';
          td.addEventListener('click', () => agir({ tipo: 'votar', alvo: j.id, tema: t }));
        }
        tr.appendChild(td);
      }
      const rodada = document.createElement('td');
      rodada.className = 'rodada';
      rodada.textContent = `+${r.totais[j.id] || 0}`;
      const total = document.createElement('td');
      total.className = 'total';
      total.textContent = (v.pontos[j.id] || 0) + (r.totais[j.id] || 0);
      tr.append(rodada, total);
      tbody.appendChild(tr);
    }
    tabela.appendChild(tbody);

    // Botão para todos: segue quando todo mundo apertar.
    const ultima = v.rodada >= v.totalRodadas;
    const jaApertei = v.prontos.includes(eu.id);
    const faltam = v.jogadores.filter((j) => !j.bot && !v.prontos.includes(j.id)).map((j) => nomeDe(j.id));
    $('#btn-proxima').disabled = jaApertei;
    $('#btn-proxima').textContent = ultima ? 'Ver resultado final' : 'Próxima rodada';
    $('#resultado-espera').textContent = jaApertei && faltam.length ? `Aguardando: ${faltam.join(', ')}…` : '';
  }

  // ---------- Fim ----------
  function mostrarFim(v) {
    const ordem = [...v.jogadores].sort((a, b) => v.pontos[b.id] - v.pontos[a.id]);
    const topo = v.pontos[ordem[0].id];
    const vencedores = ordem.filter((j) => v.pontos[j.id] === topo);
    let titulo;
    if (vencedores.length > 1) titulo = '🤝 Empate!';
    else if (vencedores[0].id === eu.id) titulo = '🏆 Você venceu!';
    else titulo = `🏆 ${vencedores[0].nome} venceu!`;
    $('#fim-titulo').textContent = titulo;

    const lista = $('#ranking');
    lista.innerHTML = '';
    ordem.forEach((j, i) => {
      const li = document.createElement('li');
      const pos = document.createElement('span');
      pos.className = 'pos';
      pos.textContent = `${i + 1}º`;
      const nome = document.createElement('span');
      nome.className = 'nome';
      nome.textContent = j.id === eu.id ? `${j.nome} (você)` : j.nome;
      const total = document.createElement('span');
      total.className = 'total';
      total.textContent = `${v.pontos[j.id]} pts`;
      li.append(pos, criarAvatar(j.nome, fotoDe(j.id)), nome, total);
      lista.appendChild(li);
    });

    $('#btn-de-novo').hidden = !souDono();
    $('#fim-espera').hidden = souDono();
    $('#fim').hidden = false;
  }

  function confirmarSaida() {
    if (modo === 'treino') return true;
    return window.confirm(modo === 'dono' ? 'Sair vai encerrar a sala para todos. Sair mesmo?' : 'Sair da sala?');
  }

  // ---------- Ligações ----------
  window.Perfil.ligarEntrada(eu, erroEntrada);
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
  $('#cfg-rodadas').addEventListener('change', mudarConfig);
  $('#btn-add-bot').addEventListener('click', adicionarBot);
  $('#cfg-limite').addEventListener('change', mudarLimite);
  $('#btn-iniciar').addEventListener('click', iniciarPartida);
  $('#btn-sair-lobby').addEventListener('click', () => { if (confirmarSaida()) sairDeTudo(); });

  $('#btn-stop').addEventListener('click', gritarStop);
  $('#btn-proxima').addEventListener('click', () => agir({ tipo: 'pronto' }));
  $('#btn-de-novo').addEventListener('click', voltarAoLobby);
  $('#btn-ver-papel').addEventListener('click', () => { fimFechado = true; $('#fim').hidden = true; });
  $('#btn-sair-fim').addEventListener('click', () => { if (confirmarSaida()) sairDeTudo(); });
  $('#btn-sair-partida').addEventListener('click', () => { if (confirmarSaida()) sairDeTudo(); });

  window.addEventListener('beforeunload', () => {
    if (conexao && modo === 'dono') conexao.enviar('encerrar', {});
  });
})();
