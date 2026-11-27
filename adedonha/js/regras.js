// Regras da Adedonha (sem nada de interface). Quem roda a partida é o navegador do dono da sala.
(function () {
  const CATEGORIAS_PADRAO = ['Nome', 'Animal', 'Cor', 'Fruta', 'Comida', 'Objeto', 'Profissão', 'Cidade/Estado/País'];
  const CATEGORIAS_EXTRAS = [
    'Marca', 'Filme/Série', 'Parte do corpo', 'Esporte', 'Famoso(a)', 'Carro', 'Time de futebol',
    'Bebida', 'Cantor(a)/Banda', 'Flor/Planta', 'Instrumento musical', 'Novela', 'Minha sogra é…', 'Verbo',
  ];
  // Letras difíceis (K, Q, W, X, Y, Z) ficam de fora, como na brincadeira de papel.
  const LETRAS = 'ABCDEFGHIJLMNOPRSTUV'.split('');
  const TAM_RESPOSTA = 40;

  const PONTOS_UNICA = 10;
  const PONTOS_REPETIDA = 5;

  // "  Abacaxí " e "abacaxi" contam como a mesma resposta.
  function normalizar(texto) {
    return String(texto || '')
      .normalize('NFD').replace(/[̀-ͯ]/g, '')
      .toLowerCase().replace(/\s+/g, ' ').trim();
  }

  const comecaCom = (texto, letra) => normalizar(texto).charAt(0) === normalizar(letra);

  function limparRespostas(respostas, categorias) {
    const limpas = {};
    for (const cat of categorias) {
      const t = respostas && typeof respostas[cat] === 'string' ? respostas[cat] : '';
      limpas[cat] = t.replace(/\s+/g, ' ').slice(0, TAM_RESPOSTA);
    }
    return limpas;
  }

  class Jogo {
    // jogadores: [{ id, nome }]   config: { categorias, rodadas, tempo (segundos, 0 = sem limite) }
    constructor(jogadores, config) {
      this.jogadores = jogadores.map((j) => ({ id: j.id, nome: j.nome }));
      this.categorias = config.categorias.slice();
      this.totalRodadas = config.rodadas;
      this.tempo = config.tempo;
      this.rodada = 0;
      this.fase = 'pronto'; // pronto → jogando → coletando → revisao → (jogando...) → fim
      this.letra = null;
      this.letrasUsadas = [];
      this.respostas = {};
      this.votos = {};
      this.stopPor = null;
      this.pontos = Object.fromEntries(this.jogadores.map((j) => [j.id, 0]));
      this.fimDaRodada = null; // horário (ms) em que o tempo acaba
    }

    temJogador(id) { return this.jogadores.some((j) => j.id === id); }

    iniciarRodada() {
      if (this.fase === 'fim' || this.rodada >= this.totalRodadas) return false;
      const livres = LETRAS.filter((l) => !this.letrasUsadas.includes(l));
      this.letra = livres[Math.floor(Math.random() * livres.length)];
      this.letrasUsadas.push(this.letra);
      this.rodada++;
      this.fase = 'jogando';
      this.respostas = {};
      this.votos = {};
      this.stopPor = null;
      this.fimDaRodada = this.tempo ? Date.now() + this.tempo * 1000 : null;
      return true;
    }

    // Respostas parciais chegam enquanto a pessoa digita (e a final logo depois do STOP).
    receberRespostas(id, respostas) {
      if (!this.temJogador(id) || (this.fase !== 'jogando' && this.fase !== 'coletando')) return false;
      this.respostas[id] = limparRespostas(respostas, this.categorias);
      return true;
    }

    // STOP só vale com todas as categorias preenchidas.
    stop(id, respostas) {
      if (this.fase !== 'jogando' || !this.temJogador(id)) return false;
      const limpas = limparRespostas(respostas, this.categorias);
      if (this.categorias.some((c) => !limpas[c].trim())) return false;
      this.respostas[id] = limpas;
      this.stopPor = id;
      this.fase = 'coletando';
      return true;
    }

    tempoEsgotado() {
      if (this.fase !== 'jogando') return false;
      this.fase = 'coletando';
      return true;
    }

    // Depois do STOP, espera um instante pelas últimas respostas e abre a revisão.
    fecharRodada() {
      if (this.fase !== 'coletando') return false;
      this.fase = 'revisao';
      return true;
    }

    // Na revisão, cada um pode contestar respostas dos outros. Clicar de novo desfaz.
    votar(id, alvo, cat) {
      if (this.fase !== 'revisao' || id === alvo || !this.temJogador(id) || !this.temJogador(alvo)) return false;
      if (!this.categorias.includes(cat)) return false;
      const chave = `${alvo}|${cat}`;
      const lista = this.votos[chave] || [];
      this.votos[chave] = lista.includes(id) ? lista.filter((x) => x !== id) : [...lista, id];
      return true;
    }

    // Resposta anulada quando a maioria dos outros jogadores contesta.
    anulada(alvo, cat) {
      const votos = (this.votos[`${alvo}|${cat}`] || []).filter((v) => this.temJogador(v) && v !== alvo).length;
      const eleitores = this.jogadores.length - 1;
      return eleitores > 0 && votos > eleitores / 2;
    }

    // Pontos da rodada: 10 resposta única, 5 repetida, 0 vazia/letra errada/anulada.
    pontuacao() {
      const detalhe = {};
      const totais = {};
      for (const j of this.jogadores) {
        detalhe[j.id] = {};
        totais[j.id] = 0;
      }
      for (const cat of this.categorias) {
        const validas = {};
        for (const j of this.jogadores) {
          const texto = (this.respostas[j.id] || {})[cat] || '';
          let status;
          if (!texto.trim()) status = 'vazia';
          else if (!comecaCom(texto, this.letra)) status = 'letra';
          else if (this.anulada(j.id, cat)) status = 'anulada';
          else status = 'valida';
          detalhe[j.id][cat] = { texto, status, pontos: 0 };
          if (status === 'valida') {
            const n = normalizar(texto);
            validas[n] = (validas[n] || 0) + 1;
          }
        }
        for (const j of this.jogadores) {
          const d = detalhe[j.id][cat];
          if (d.status !== 'valida') continue;
          const repetida = validas[normalizar(d.texto)] > 1;
          d.status = repetida ? 'repetida' : 'unica';
          d.pontos = repetida ? PONTOS_REPETIDA : PONTOS_UNICA;
          totais[j.id] += d.pontos;
        }
      }
      return { detalhe, totais };
    }

    // Soma os pontos da rodada e vai para a próxima (ou para o fim).
    proximaRodada() {
      if (this.fase !== 'revisao') return false;
      const { totais } = this.pontuacao();
      for (const id in totais) this.pontos[id] = (this.pontos[id] || 0) + totais[id];
      if (this.rodada >= this.totalRodadas) {
        this.fase = 'fim';
        return true;
      }
      return this.iniciarRodada();
    }

    removerJogador(id) {
      this.jogadores = this.jogadores.filter((j) => j.id !== id);
      delete this.respostas[id];
    }

    // O que vai para a tela de todos. As respostas dos outros só aparecem na revisão.
    estado() {
      const revelar = this.fase === 'revisao' || this.fase === 'fim';
      return {
        fase: this.fase,
        rodada: this.rodada,
        totalRodadas: this.totalRodadas,
        letra: this.letra,
        categorias: this.categorias,
        tempo: this.tempo,
        restanteMs: this.fimDaRodada ? Math.max(0, this.fimDaRodada - Date.now()) : null,
        stopPor: this.stopPor,
        jogadores: this.jogadores,
        pontos: this.pontos,
        votos: revelar ? this.votos : {},
        pontuacao: this.fase === 'revisao' ? this.pontuacao() : null,
      };
    }
  }

  window.Adedonha = { Jogo, CATEGORIAS_PADRAO, CATEGORIAS_EXTRAS, LETRAS, normalizar, comecaCom, PONTOS_UNICA, PONTOS_REPETIDA };
})();
