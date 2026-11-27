// Telas (entrada, sala de espera, rodada, revisão, fim) e ligação entre interface, regras e rede.
//
// Modos:
//  - 'treino':    sozinho, tudo local.
//  - 'dono':      criou a sala. Roda o Jogo (regras.js) e transmite o estado para os outros.
//  - 'convidado': entrou numa sala. Envia respostas/ações e desenha o que o dono manda.
(function () {
  const { Jogo, CATEGORIAS_PADRAO, CATEGORIAS_EXTRAS, LETRAS, comecaCom } = window.Adedonha;
  const { conectar, gerarCodigo } = window.Salas;
  const { criarAvatar, nomeLivre, fotoValida } = window.Perfil;

  const JOGO = 'adedonha';        // prefixo dos canais das salas
  const MAX_JOGADORES = 10;
  const MIN_CATEGORIAS = 2;
  const ESPERA_COLETA = 1500;     // depois do STOP, tempo para chegarem as últimas respostas
  const ATRASO_ENVIO = 700;       // respostas parciais vão para o dono enquanto a pessoa digita
  const TEMPO_SORTEIO = 900;      // animação da letra girando

  const $ = (s) => document.querySelector(s);
  const novoId = () =>
    (window.crypto && crypto.randomUUID) ? crypto.randomUUID() : Math.random().toString(36).slice(2) + Date.now().toString(36);

  // ---------- Estado ----------
  const eu = { id: novoId(), nome: '', foto: null };
  let modo = null;
  let conexao = null;
  let sala = null;        // { codigo, donoId, jogadores: [{id, nome, foto}], config, emJogo }
  let jogo = null;        // só no dono / treino
  let visao = null;       // último estado recebido
  let vistos = new Set();
  let timerEntrada = null;
  let timerAviso = null;
  let timerTempo = null;
  let timerColeta = null;
  let timerEnvio = null;
  let prazo = null;       // horário local em que o tempo da rodada acaba
  let rodadaDesenhada = null;
  let coletaEnviada = null;

  const configPadrao = () => ({ categorias: CATEGORIAS_PADRAO.slice(), rodadas: 5, tempo: 90 });
  const souDono = () => modo === 'dono' || modo === 'treino';

  // ---------- Utilidades ----------
  function mostrarTela(id) {
    for (const t of ['#entrada', '#lobby', '#partida']) $(t).hidden = t !== id;
    if (id !== '#partida') $('#fim').hidden = true;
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

  function nomeDe(id, v = visao) {
    if (id === eu.id) return 'Você';
    const j = (v && v.jogadores.find((x) => x.id === id)) || (sala && sala.jogadores.find((x) => x.id === id));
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
    sala = { codigo, donoId: eu.id, jogadores: [{ id: eu.id, nome: eu.nome, foto: eu.foto }], config: configPadrao(), emJogo: false };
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
    sala = { codigo: null, donoId: eu.id, jogadores: [{ id: eu.id, nome: eu.nome, foto: eu.foto }], config: configPadrao(), emJogo: false };
    desenharLobby();
    mostrarTela('#lobby');
  }

  function pararTimersDono() {
    clearTimeout(timerTempo);
    clearTimeout(timerColeta);
  }

  function sairDeTudo() {
    clearTimeout(timerEntrada);
    clearTimeout(timerEnvio);
    pararTimersDono();
    if (conexao) {
      if (modo === 'dono') conexao.enviar('encerrar', {});
      conexao.sair();
    }
    conexao = null;
    jogo = null;
    sala = null;
    visao = null;
    modo = null;
    rodadaDesenhada = null;
    carregando();
    mostrarTela('#entrada');
  }

  // ---------- Dono da sala ----------
  function publicarSala() {
    if (conexao && modo === 'dono') conexao.enviar('sala', sala);
    desenharLobby();
  }

  function transmitir() {
    const estado = jogo.estado();
    if (conexao) conexao.enviar('estado', estado);
    receberEstado(estado);

    // Relógio da rodada e espera das últimas respostas depois do STOP.
    pararTimersDono();
    if (estado.fase === 'jogando' && estado.restanteMs !== null) {
      timerTempo = setTimeout(() => { if (jogo && jogo.tempoEsgotado()) transmitir(); }, estado.restanteMs);
    } else if (estado.fase === 'coletando') {
      timerColeta = setTimeout(() => { if (jogo && jogo.fecharRodada()) transmitir(); }, ESPERA_COLETA);
    }
  }

  function iniciarPartida() {
    if (!souDono() || sala.config.categorias.length < MIN_CATEGORIAS) return;
    sala.emJogo = true;
    publicarSala();
    jogo = new Jogo(sala.jogadores, sala.config);
    jogo.iniciarRodada();
    transmitir();
  }

  function proximaRodada() {
    if (!souDono() || !jogo || !jogo.proximaRodada()) return;
    transmitir();
  }

  function voltarAoLobby() {
    if (!souDono()) return;
    pararTimersDono();
    jogo = null;
    visao = null;
    rodadaDesenhada = null;
    sala.jogadores = sala.jogadores.filter((j) => j.id === eu.id || vistos.has(j.id));
    sala.emJogo = false;
    publicarSala();
    mostrarTela('#lobby');
  }

  // Ações de qualquer jogador (inclusive do próprio dono) chegam aqui.
  function acaoDe(id, a) {
    if (!jogo) return;
    switch (a.tipo) {
      case 'respostas':
        jogo.receberRespostas(id, a.respostas); // não muda nada na tela de ninguém
        break;
      case 'stop':
        if (jogo.stop(id, a.respostas)) transmitir();
        break;
      case 'votar':
        if (jogo.votar(id, a.alvo, a.categoria)) transmitir();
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
      if (sala.jogadores.length >= MAX_JOGADORES) return conexao.enviar('recusado', { id: dados.id, motivo: 'A sala está cheia.' });
      const nome = String(dados.nome || 'Jogador').slice(0, 16);
      sala.jogadores.push({ id: dados.id, nome: nomeLivre(nome, sala.jogadores), foto: fotoValida(dados.foto) });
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
    const sairam = sala.jogadores.filter((j) => j.id !== eu.id && vistos.has(j.id) && !ids.includes(j.id));
    if (!sairam.length) return;
    for (const j of sairam) {
      vistos.delete(j.id);
      sala.jogadores = sala.jogadores.filter((x) => x.id !== j.id);
      if (jogo) jogo.removerJogador(j.id);
      avisar(`${j.nome} saiu da sala.`);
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
        rodadaDesenhada = null;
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
      if (j.id === sala.donoId && online) selos.push('dono');
      if (j.id === eu.id) selos.push('você');
      for (const s of selos) {
        const b = document.createElement('span');
        b.className = `selo selo-${s === 'você' ? 'voce' : s}`;
        b.textContent = s;
        li.appendChild(b);
      }
      if (dono && j.id !== eu.id && !sala.emJogo) {
        const x = document.createElement('button');
        x.className = 'remover';
        x.title = 'Remover jogador';
        x.textContent = '×';
        x.addEventListener('click', () => {
          sala.jogadores = sala.jogadores.filter((p) => p.id !== j.id);
          publicarSala();
        });
        li.appendChild(x);
      }
      lista.appendChild(li);
    }

    // Categorias: o dono escolhe, os outros só veem.
    const cfg = sala.config;
    const box = $('#categorias');
    box.innerHTML = '';
    box.classList.toggle('travada', !dono);
    for (const cat of [...CATEGORIAS_PADRAO, ...CATEGORIAS_EXTRAS]) {
      const marcada = cfg.categorias.includes(cat);
      if (!dono && !marcada) continue;
      const label = document.createElement('label');
      label.className = marcada ? 'marcada' : '';
      label.textContent = cat;
      if (dono) label.addEventListener('click', () => alternarCategoria(cat));
      box.appendChild(label);
    }
    $('#qtd-categorias').textContent = dono
      ? `(${cfg.categorias.length} escolhidas, clique para marcar)`
      : `(${cfg.categorias.length})`;

    $('#cfg-rodadas').value = String(cfg.rodadas);
    $('#cfg-tempo').value = String(cfg.tempo);
    $('#cfg-rodadas').disabled = !dono;
    $('#cfg-tempo').disabled = !dono;

    $('#btn-iniciar').hidden = !dono;
    $('#lobby-espera').hidden = dono;
    const poucas = cfg.categorias.length < MIN_CATEGORIAS;
    $('#btn-iniciar').disabled = poucas;
    $('#btn-iniciar').textContent = poucas ? `Escolha pelo menos ${MIN_CATEGORIAS} categorias` : 'Começar';
    $('#btn-sair-lobby').textContent = modo === 'treino' ? 'Voltar' : 'Sair da sala';
  }

  function alternarCategoria(cat) {
    if (!souDono() || sala.emJogo) return;
    const todas = [...CATEGORIAS_PADRAO, ...CATEGORIAS_EXTRAS];
    const atuais = sala.config.categorias;
    const novas = atuais.includes(cat) ? atuais.filter((c) => c !== cat) : [...atuais, cat];
    sala.config.categorias = todas.filter((c) => novas.includes(c)); // mantém a ordem da lista
    publicarSala();
  }

  function mudarConfig() {
    if (!souDono() || sala.emJogo) return;
    sala.config.rodadas = Number($('#cfg-rodadas').value);
    sala.config.tempo = Number($('#cfg-tempo').value);
    publicarSala();
  }

  // ---------- Partida ----------
  function agir(acao) {
    if (modo === 'convidado') conexao.enviar('acao', { ...acao, id: eu.id });
    else acaoDe(eu.id, acao);
  }

  function minhasRespostas() {
    const r = {};
    document.querySelectorAll('#campos input').forEach((inp) => { r[inp.dataset.cat] = inp.value; });
    return r;
  }

  function receberEstado(estado) {
    visao = estado;
    prazo = estado.restanteMs !== null ? Date.now() + estado.restanteMs : null;
    if ($('#partida').hidden) mostrarTela('#partida');
    desenharPartida();
  }

  function desenharPartida() {
    const v = visao;
    if (!v) return;
    $('#partida-sala').textContent = sala && sala.codigo ? `Sala ${sala.codigo}` : 'Treino';
    $('#partida-rodada').textContent = `Rodada ${v.rodada} de ${v.totalRodadas}`;

    const chave = `${v.rodada}-${v.letra}`;
    if (chave !== rodadaDesenhada) {
      rodadaDesenhada = chave;
      coletaEnviada = null;
      montarCampos(v);
      sortearLetra(v.letra);
    }

    const respondendo = v.fase === 'jogando' || v.fase === 'coletando';
    $('#formulario').hidden = !respondendo;
    $('#revisao').hidden = v.fase !== 'revisao';
    document.querySelectorAll('#campos input').forEach((inp) => { inp.disabled = v.fase !== 'jogando'; });
    $('#btn-stop').disabled = v.fase !== 'jogando';

    let situacao = '';
    if (v.fase === 'jogando') situacao = 'Preencha tudo e aperte STOP!';
    else if (v.fase === 'coletando') situacao = !v.stopPor ? 'Acabou o tempo!' : v.stopPor === eu.id ? 'Você gritou STOP!' : `STOP! de ${nomeDe(v.stopPor)}`;
    else if (v.fase === 'revisao') situacao = v.stopPor ? `${nomeDe(v.stopPor)} gritou STOP. Hora de conferir!` : 'Hora de conferir!';
    else if (v.fase === 'fim') situacao = 'Fim de jogo!';
    $('#situacao').textContent = situacao;

    // Depois do STOP, manda as respostas finais na hora.
    if (v.fase === 'coletando' && coletaEnviada !== chave) {
      coletaEnviada = chave;
      clearTimeout(timerEnvio);
      agir({ tipo: 'respostas', respostas: minhasRespostas() });
      if (v.stopPor && v.stopPor !== eu.id) avisar(`STOP! ${nomeDe(v.stopPor)} terminou primeiro.`);
    }

    if (v.fase === 'revisao') desenharRevisao(v);
    atualizarRelogio();

    if (v.fase === 'fim') mostrarFim(v);
    else $('#fim').hidden = true;
  }

  function montarCampos(v) {
    const campos = $('#campos');
    campos.innerHTML = '';
    for (const cat of v.categorias) {
      const label = document.createElement('label');
      label.className = 'campo';
      const titulo = document.createElement('span');
      titulo.textContent = cat;
      const inp = document.createElement('input');
      inp.dataset.cat = cat;
      inp.maxLength = 40;
      inp.placeholder = `${cat} com ${v.letra}…`;
      inp.addEventListener('input', () => {
        inp.classList.toggle('errada', !!inp.value.trim() && !comecaCom(inp.value, v.letra));
        // Enquanto digita, o dono vai recebendo (assim nada se perde se alguém der STOP).
        clearTimeout(timerEnvio);
        timerEnvio = setTimeout(() => agir({ tipo: 'respostas', respostas: minhasRespostas() }), ATRASO_ENVIO);
      });
      // Enter pula para a próxima categoria; na última, tenta o STOP.
      inp.addEventListener('keydown', (e) => {
        if (e.key !== 'Enter') return;
        e.preventDefault();
        const todos = [...document.querySelectorAll('#campos input')];
        const prox = todos[todos.indexOf(inp) + 1];
        if (prox) prox.focus();
        else $('#formulario').requestSubmit();
      });
      label.append(titulo, inp);
      campos.appendChild(label);
    }
  }

  // A letra "gira" um pouco antes de aparecer.
  function sortearLetra(letra) {
    const el = $('#letra');
    el.classList.remove('revelada');
    el.classList.add('sorteando');
    const giro = setInterval(() => { el.textContent = LETRAS[Math.floor(Math.random() * LETRAS.length)]; }, 70);
    setTimeout(() => {
      clearInterval(giro);
      el.textContent = letra;
      el.classList.remove('sorteando');
      void el.offsetWidth;
      el.classList.add('revelada');
      const primeiro = $('#campos input');
      if (primeiro && !primeiro.disabled) primeiro.focus();
    }, TEMPO_SORTEIO);
  }

  function atualizarRelogio() {
    const el = $('#relogio');
    const v = visao;
    if (!v || v.fase !== 'jogando' || prazo === null) {
      el.textContent = '';
      el.classList.remove('acabando');
      return;
    }
    const resta = Math.max(0, Math.ceil((prazo - Date.now()) / 1000));
    el.textContent = `${Math.floor(resta / 60)}:${String(resta % 60).padStart(2, '0')}`;
    el.classList.toggle('acabando', resta <= 10);
  }
  setInterval(atualizarRelogio, 250);

  function gritarStop(e) {
    e.preventDefault();
    if (!visao || visao.fase !== 'jogando') return;
    const respostas = minhasRespostas();
    const faltando = visao.categorias.filter((c) => !(respostas[c] || '').trim());
    if (faltando.length) {
      avisar(`Falta preencher: ${faltando.join(', ')}.`);
      const vazio = [...document.querySelectorAll('#campos input')].find((i) => !i.value.trim());
      if (vazio) vazio.focus();
      return;
    }
    clearTimeout(timerEnvio);
    agir({ tipo: 'stop', respostas });
  }

  // ---------- Revisão ----------
  const ROTULO = { unica: '', repetida: 'repetida', vazia: '', letra: 'outra letra', anulada: 'anulada' };

  function desenharRevisao(v) {
    const { detalhe, totais } = v.pontuacao;
    const tabela = $('#tabela');
    tabela.innerHTML = '';
    const outros = v.jogadores.length - 1;
    $('#dica-contestar').hidden = outros === 0;

    for (const cat of v.categorias) {
      const bloco = document.createElement('div');
      bloco.className = 'bloco-cat';
      const h = document.createElement('h4');
      h.textContent = cat;
      bloco.appendChild(h);

      for (const j of v.jogadores) {
        const d = detalhe[j.id][cat];
        const linha = document.createElement('div');
        linha.className = `resp ${d.status}`;
        const texto = document.createElement('span');
        texto.className = 'texto' + (d.status === 'vazia' ? ' vazia' : '');
        texto.textContent = d.status === 'vazia' ? 'em branco' : d.texto;
        texto.title = ROTULO[d.status] ? `${j.nome}: ${ROTULO[d.status]}` : j.nome;
        const pts = document.createElement('span');
        pts.className = 'pts' + (d.pontos ? '' : ' zero');
        pts.textContent = d.pontos ? `+${d.pontos}` : '0';
        linha.append(criarAvatar(j.nome, fotoDe(j.id)), texto);

        // Contestar: só respostas dos outros que não estão vazias nem com letra errada.
        const votos = v.votos[`${j.id}|${cat}`] || [];
        if (outros > 0 && j.id !== eu.id && d.status !== 'vazia' && d.status !== 'letra') {
          const b = document.createElement('button');
          b.className = 'contestar' + (votos.includes(eu.id) ? ' meu' : '');
          b.title = votos.includes(eu.id) ? 'Desfazer contestação' : 'Contestar esta resposta';
          b.innerHTML = '✗';
          if (votos.length) {
            const n = document.createElement('span');
            n.textContent = `${votos.length}/${outros}`;
            b.appendChild(n);
          }
          b.addEventListener('click', () => agir({ tipo: 'votar', alvo: j.id, categoria: cat }));
          linha.appendChild(b);
        } else if (votos.length) {
          const n = document.createElement('span');
          n.className = 'dica-inline';
          n.textContent = `✗ ${votos.length}/${outros}`;
          linha.appendChild(n);
        }
        linha.appendChild(pts);
        bloco.appendChild(linha);
      }
      tabela.appendChild(bloco);
    }

    // Placar: pontos desta rodada e total até agora.
    const placar = $('#placar-rodada');
    placar.innerHTML = '';
    const ordem = [...v.jogadores].sort((a, b) => (v.pontos[b.id] + totais[b.id]) - (v.pontos[a.id] + totais[a.id]));
    for (const j of ordem) {
      const item = document.createElement('div');
      item.className = 'item';
      const nome = document.createElement('span');
      nome.textContent = j.id === eu.id ? 'Você' : j.nome;
      const mais = document.createElement('span');
      mais.className = 'mais';
      mais.textContent = `+${totais[j.id]}`;
      const total = document.createElement('span');
      total.textContent = `= ${v.pontos[j.id] + totais[j.id]}`;
      item.append(criarAvatar(j.nome, fotoDe(j.id)), nome, mais, total);
      placar.appendChild(item);
    }

    const ultima = v.rodada >= v.totalRodadas;
    $('#btn-proxima').hidden = !souDono();
    $('#btn-proxima').textContent = ultima ? 'Ver resultado' : 'Próxima rodada';
    $('#revisao-espera').hidden = souDono();
  }

  // ---------- Fim ----------
  function mostrarFim(v) {
    const ordem = [...v.jogadores].sort((a, b) => v.pontos[b.id] - v.pontos[a.id]);
    const topo = ordem.length ? v.pontos[ordem[0].id] : 0;
    const vencedores = ordem.filter((j) => v.pontos[j.id] === topo);
    let titulo;
    if (ordem.length === 1) titulo = `Você fez ${topo} pontos!`;
    else if (vencedores.length > 1) titulo = '🤝 Empate!';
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
  $('#cfg-tempo').addEventListener('change', mudarConfig);
  $('#btn-iniciar').addEventListener('click', iniciarPartida);
  $('#btn-sair-lobby').addEventListener('click', () => { if (confirmarSaida()) sairDeTudo(); });

  $('#formulario').addEventListener('submit', gritarStop);
  $('#btn-proxima').addEventListener('click', proximaRodada);
  $('#btn-de-novo').addEventListener('click', voltarAoLobby);
  $('#btn-sair-fim').addEventListener('click', () => { if (confirmarSaida()) sairDeTudo(); });
  $('#btn-sair-partida').addEventListener('click', () => { if (confirmarSaida()) sairDeTudo(); });

  window.addEventListener('beforeunload', () => {
    if (conexao && modo === 'dono') conexao.enviar('encerrar', {});
  });
})();
