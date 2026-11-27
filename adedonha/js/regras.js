// Regras da Adedonha (sem nada de interface). Quem roda a partida é o navegador do dono da sala.
//
// Cada rodada é uma linha do papel:
//  1. 'dedos':     cada um escolhe de 1 a 5 dedos; a soma conta o alfabeto e dá a letra (5 = E).
//  2. 'revelando': todos veem os dedos, a soma e a letra.
//  3. 'jogando':   todos preenchem ao mesmo tempo, sem relógio; o primeiro a completar tudo e gritar STOP encerra.
//  4. 'coletando': chegam as últimas respostas.
//  5. 'resultado': todas as respostas aparecem conferidas; quando todos apertam "Próxima rodada", segue.
(function () {
  const { normalizar, doTema, opcoes } = window.AdedonhaPalavras;

  const ALFABETO = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split(''); // com K, W e Y
  const TAM_RESPOSTA = 40;
  const PONTOS_UNICA = 10;
  const PONTOS_REPETIDA = 5;
  const CHANCE_BOT_RESPONDER = 0.8; // bots às vezes deixam em branco

  // Soma dos dedos → letra. Passou do Z, recomeça no A.
  const letraDaSoma = (soma) => ALFABETO[(soma - 1) % ALFABETO.length];

  const comecaCom = (texto, letra) => normalizar(texto).charAt(0) === normalizar(letra);

  // Situação de uma resposta: vazia, letra (começa com outra letra), tema (não é do tema) ou valida.
  function conferir(tema, texto, letra) {
    if (!normalizar(texto)) return 'vazia';
    if (!comecaCom(texto, letra)) return 'letra';
    if (!doTema(tema, texto)) return 'tema';
    return 'valida';
  }

  function limparRespostas(respostas, temas) {
    const limpas = {};
    for (const t of temas) {
      const v = respostas && typeof respostas[t] === 'string' ? respostas[t] : '';
      limpas[t] = v.replace(/\s+/g, ' ').slice(0, TAM_RESPOSTA);
    }
    return limpas;
  }

  // Bot escolhe palavras do banco, preferindo as mais comuns (assim às vezes repete com alguém).
  function respostasDoBot(temas, letra) {
    const r = {};
    for (const t of temas) {
      const lista = opcoes(t, letra);
      r[t] = lista.length && Math.random() < CHANCE_BOT_RESPONDER
        ? lista[Math.floor(Math.random() ** 1.5 * lista.length)]
        : '';
    }
    return r;
  }

  class Jogo {
    // jogadores: [{ id, nome, bot }]   config: { temas, rodadas }
    constructor(jogadores, config) {
      this.jogadores = jogadores.map((j) => ({ id: j.id, nome: j.nome, bot: !!j.bot }));
      this.temas = config.temas.slice();
      this.totalRodadas = config.rodadas;
      this.prontos = []; // quem já apertou "Próxima rodada" na conferência
      this.rodada = 0;
      this.fase = 'pronto';
      this.dedos = {};
      this.soma = null;
      this.letra = null;
      this.respostas = {};
      this.stopPor = null;
      this.pontos = Object.fromEntries(this.jogadores.map((j) => [j.id, 0]));
      this.linhas = Object.fromEntries(this.jogadores.map((j) => [j.id, []])); // o papel de cada um
      this.ultimoResultado = null;
    }

    get terminou() { return this.fase === 'fim'; }
    jogador(id) { return this.jogadores.find((j) => j.id === id); }
    temJogador(id) { return !!this.jogador(id); }

    // ---------- 1. Dedos ----------
    iniciarRodada() {
      if (this.rodada >= this.totalRodadas) return false;
      this.rodada++;
      this.fase = 'dedos';
      this.dedos = {};
      this.soma = null;
      this.letra = null;
      this.respostas = {};
      this.stopPor = null;
      this.prontos = [];
      for (const j of this.jogadores) if (j.bot) this.dedos[j.id] = 1 + Math.floor(Math.random() * 5);
      this.revelarSeTodos();
      return true;
    }

    escolherDedos(id, n) {
      if (this.fase !== 'dedos' || !this.temJogador(id) || this.dedos[id]) return false;
      if (!Number.isInteger(n) || n < 1 || n > 5) return false;
      this.dedos[id] = n;
      this.revelarSeTodos();
      return true;
    }

    // Demorou demais para escolher: o jogo escolhe por quem faltou.
    dedosEsgotado() {
      if (this.fase !== 'dedos') return false;
      for (const j of this.jogadores) if (!this.dedos[j.id]) this.dedos[j.id] = 1 + Math.floor(Math.random() * 5);
      return this.revelarSeTodos();
    }

    revelarSeTodos() {
      if (this.jogadores.some((j) => !this.dedos[j.id])) return false;
      this.soma = this.jogadores.reduce((s, j) => s + this.dedos[j.id], 0);
      this.letra = letraDaSoma(this.soma);
      this.fase = 'revelando';
      return true;
    }

    // ---------- 2. Escrita ----------
    comecarEscrita() {
      if (this.fase !== 'revelando') return false;
      this.fase = 'jogando';
      this.respostas = {};
      for (const j of this.jogadores) if (j.bot) this.respostas[j.id] = respostasDoBot(this.temas, this.letra);
      return true;
    }

    // Bots que preencheram tudo podem gritar STOP (o motor decide quando).
    botsQuePodemStop() {
      return this.jogadores.filter((j) => j.bot && this.completo(this.respostas[j.id])).map((j) => j.id);
    }

    completo(respostas) {
      return !!respostas && this.temas.every((t) => (respostas[t] || '').trim());
    }

    receberRespostas(id, respostas) {
      const j = this.jogador(id);
      if (!j || j.bot || (this.fase !== 'jogando' && this.fase !== 'coletando')) return false;
      this.respostas[id] = limparRespostas(respostas, this.temas);
      return true;
    }

    // STOP só vale com todos os temas preenchidos.
    stop(id, respostas) {
      if (this.fase !== 'jogando' || !this.temJogador(id)) return false;
      const limpas = this.jogador(id).bot ? this.respostas[id] : limparRespostas(respostas, this.temas);
      if (!this.completo(limpas)) return false;
      this.respostas[id] = limpas;
      this.stopPor = id;
      this.fase = 'coletando';
      return true;
    }

    // ---------- 3. Resultado ----------
    // 10 pontos para resposta só sua, 5 para repetida, 0 para vazia/outra letra/fora do tema.
    pontuar() {
      const detalhe = {};
      const totais = {};
      for (const j of this.jogadores) {
        detalhe[j.id] = {};
        totais[j.id] = 0;
      }
      for (const tema of this.temas) {
        const contagem = {};
        for (const j of this.jogadores) {
          const texto = (this.respostas[j.id] || {})[tema] || '';
          const status = conferir(tema, texto, this.letra);
          detalhe[j.id][tema] = { texto, status, pontos: 0 };
          if (status === 'valida') {
            const n = normalizar(texto);
            contagem[n] = (contagem[n] || 0) + 1;
          }
        }
        for (const j of this.jogadores) {
          const d = detalhe[j.id][tema];
          if (d.status !== 'valida') continue;
          const repetida = contagem[normalizar(d.texto)] > 1;
          d.status = repetida ? 'repetida' : 'unica';
          d.pontos = repetida ? PONTOS_REPETIDA : PONTOS_UNICA;
          totais[j.id] += d.pontos;
        }
      }
      return { detalhe, totais };
    }

    fecharRodada() {
      if (this.fase !== 'coletando') return false;
      const { detalhe, totais } = this.pontuar();
      for (const j of this.jogadores) {
        this.pontos[j.id] = (this.pontos[j.id] || 0) + totais[j.id];
        this.linhas[j.id].push({ letra: this.letra, celulas: detalhe[j.id], total: totais[j.id] });
      }
      this.ultimoResultado = { rodada: this.rodada, letra: this.letra, detalhe, totais, stopPor: this.stopPor };
      this.prontos = [];
      this.fase = 'resultado';
      return true;
    }

    // Cada um aperta "Próxima rodada" depois de conferir; quando todos (menos bots) apertam, segue.
    marcarPronto(id) {
      const j = this.jogador(id);
      if (this.fase !== 'resultado' || !j || j.bot || this.prontos.includes(id)) return false;
      this.prontos.push(id);
      this.seguirSeTodosProntos();
      return true;
    }

    faltamProntos() {
      return this.jogadores.filter((j) => !j.bot && !this.prontos.includes(j.id)).map((j) => j.id);
    }

    seguirSeTodosProntos() {
      if (this.fase === 'resultado' && !this.faltamProntos().length) this.proximaRodada();
    }

    proximaRodada() {
      if (this.fase !== 'resultado') return false;
      if (this.rodada >= this.totalRodadas) {
        this.fase = 'fim';
        return true;
      }
      return this.iniciarRodada();
    }

    // Quem sai no meio da partida vira bot (como no UNO).
    virarBot(id) {
      const j = this.jogador(id);
      if (!j || j.bot) return false;
      j.bot = true;
      j.nome += ' (bot)';
      if (this.fase === 'dedos' && !this.dedos[id]) {
        this.dedos[id] = 1 + Math.floor(Math.random() * 5);
        this.revelarSeTodos();
      }
      this.seguirSeTodosProntos();
      return true;
    }

    // O que vai para a tela de todos. As respostas da linha atual só aparecem no resultado.
    estado() {
      const escondeDedos = this.fase === 'dedos';
      return {
        fase: this.fase,
        rodada: this.rodada,
        totalRodadas: this.totalRodadas,
        temas: this.temas,
        jogadores: this.jogadores,
        dedos: escondeDedos ? {} : this.dedos,
        escolheram: Object.keys(this.dedos),
        soma: this.soma,
        letra: this.letra,
        stopPor: this.stopPor,
        pontos: this.pontos,
        linhas: this.linhas,
        resultado: this.fase === 'resultado' ? this.ultimoResultado : null,
        prontos: this.prontos,
      };
    }
  }

  window.Adedonha = { Jogo, ALFABETO, letraDaSoma, conferir, comecaCom, PONTOS_UNICA, PONTOS_REPETIDA };
})();
