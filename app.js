'use strict';
/* Meu Diário de Evolução — PWA 100% local.
   Dados pessoais SOMENTE no IndexedDB do aparelho. Nenhum envio externo. */

/* ================= Funções puras (testáveis em Node) ================= */

var PERGUNTAS = [
  { chave: 'humor', rotulo: 'Humor' },
  { chave: 'disposicaoFisica', rotulo: 'Disposição física' },
  { chave: 'disposicaoMental', rotulo: 'Disposição mental' },
  { chave: 'qualidadeSono', rotulo: 'Qualidade do sono' },
  { chave: 'atividadeFisica', rotulo: 'Atividade física' },
  { chave: 'consumoAgua', rotulo: 'Consumo de água' },
  { chave: 'alimentacao', rotulo: 'Alimentação' },
  { chave: 'controleGastos', rotulo: 'Controle dos gastos' },
  { chave: 'resultadoFinanceiro', rotulo: 'Resultado financeiro' },
  { chave: 'trabalhoPrincipal', rotulo: 'Desempenho no trabalho principal' },
  { chave: 'trabalhoExtra', rotulo: 'Desempenho no trabalho extra' }
];
var ATIVIDADES = ['academia', 'tenis', 'caminhada', 'corrida', 'descanso', 'outra'];
var ROTULO_ATIVIDADE = {
  academia: 'Academia', tenis: 'Tênis', caminhada: 'Caminhada',
  corrida: 'Corrida', descanso: 'Descanso', outra: 'Outra'
};

function ehNumero(v) { return typeof v === 'number' && isFinite(v); }

function media(valores) {
  var xs = (valores || []).filter(ehNumero);
  if (!xs.length) return null;
  var soma = 0;
  for (var i = 0; i < xs.length; i++) soma += xs[i];
  return soma / xs.length;
}

function minimo(valores) {
  var xs = (valores || []).filter(ehNumero);
  return xs.length ? Math.min.apply(null, xs) : null;
}
function maximo(valores) {
  var xs = (valores || []).filter(ehNumero);
  return xs.length ? Math.max.apply(null, xs) : null;
}

/* Correlação de Pearson entre pares [x,y]. null se n<3 ou variância zero. */
function pearson(pares) {
  var pts = (pares || []).filter(function (p) { return p && ehNumero(p[0]) && ehNumero(p[1]); });
  var n = pts.length;
  if (n < 3) return null;
  var mx = media(pts.map(function (p) { return p[0]; }));
  var my = media(pts.map(function (p) { return p[1]; }));
  var sxy = 0, sxx = 0, syy = 0;
  pts.forEach(function (p) {
    var dx = p[0] - mx, dy = p[1] - my;
    sxy += dx * dy; sxx += dx * dx; syy += dy * dy;
  });
  if (sxx === 0 || syy === 0) return null;
  return sxy / Math.sqrt(sxx * syy);
}

/* Regressão linear simples y ~ x. Retorna {inclinacao, intercepto, n} ou null. */
function regressaoLinear(pares) {
  var pts = (pares || []).filter(function (p) { return p && ehNumero(p[0]) && ehNumero(p[1]); });
  var n = pts.length;
  if (n < 2) return null;
  var mx = media(pts.map(function (p) { return p[0]; }));
  var my = media(pts.map(function (p) { return p[1]; }));
  var sxy = 0, sxx = 0;
  pts.forEach(function (p) { sxy += (p[0] - mx) * (p[1] - my); sxx += (p[0] - mx) * (p[0] - mx); });
  if (sxx === 0) return null;
  var inclinacao = sxy / sxx;
  return { inclinacao: inclinacao, intercepto: my - inclinacao * mx, n: n };
}

/* Tendência: compara média da 2ª metade com a 1ª metade da série ordenada. */
function tendenciaMetades(valores) {
  var xs = (valores || []).filter(ehNumero);
  if (xs.length < 4) return null;
  var meio = Math.floor(xs.length / 2);
  var primeira = media(xs.slice(0, meio));
  var segunda = media(xs.slice(xs.length - meio));
  return { primeira: primeira, segunda: segunda, diferenca: segunda - primeira, n: xs.length };
}

function mediaGeralRegistro(r) {
  if (!r) return null;
  return media(PERGUNTAS.map(function (p) { return r[p.chave]; }));
}

/* ---- Datas (chave YYYY-MM-DD, sempre horário local) ---- */
function chaveData(d) {
  var ano = d.getFullYear();
  var mes = String(d.getMonth() + 1).padStart(2, '0');
  var dia = String(d.getDate()).padStart(2, '0');
  return ano + '-' + mes + '-' + dia;
}
function parseChave(chave) {
  if (typeof chave !== 'string') return null;
  var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(chave);
  if (!m) return null;
  var d = new Date(+m[1], +m[2] - 1, +m[3]);
  if (d.getFullYear() !== +m[1] || d.getMonth() !== +m[2] - 1 || d.getDate() !== +m[3]) return null;
  return d;
}
function somarDias(chave, dias) {
  var d = parseChave(chave);
  if (!d) return null;
  d.setDate(d.getDate() + dias);
  return chaveData(d);
}
function diferencaDias(a, b) { /* b - a em dias */
  var da = parseChave(a), db = parseChave(b);
  if (!da || !db) return null;
  return Math.round((db - da) / 86400000);
}
function formatarDataBR(chave) {
  var d = parseChave(chave);
  if (!d) return chave || '';
  return String(d.getDate()).padStart(2, '0') + '/' +
    String(d.getMonth() + 1).padStart(2, '0') + '/' + d.getFullYear();
}

/* Filtra registros (ordenados por data) dentro de [inicio, fim] inclusive. */
function filtrarPeriodo(registros, inicio, fim) {
  return (registros || []).filter(function (r) {
    return r && r.data >= inicio && r.data <= fim;
  }).slice().sort(function (a, b) { return a.data < b.data ? -1 : a.data > b.data ? 1 : 0; });
}

/* Janela de N dias terminando em `fim`, e a janela anterior equivalente. */
function janelasComparacao(fim, dias) {
  return {
    atual: { inicio: somarDias(fim, -(dias - 1)), fim: fim },
    anterior: { inicio: somarDias(fim, -(2 * dias - 1)), fim: somarDias(fim, -dias) }
  };
}

function serieDe(registros, chave) {
  return (registros || []).map(function (r) {
    if (chave === 'mediaGeral') return mediaGeralRegistro(r);
    var v = r[chave];
    return ehNumero(v) ? v : null;
  });
}

function estatisticasSerie(registros, chave) {
  var valores = serieDe(registros, chave).filter(ehNumero);
  return {
    n: valores.length,
    media: media(valores),
    minimo: minimo(valores),
    maximo: maximo(valores),
    tendencia: tendenciaMetades(valores)
  };
}

/* ---- Validação de um registro ---- */
function validarRegistro(r) {
  var erros = [];
  if (!r || typeof r !== 'object') return ['Registro inválido.'];
  if (!parseChave(r.data)) erros.push('Data inválida (esperado AAAA-MM-DD).');
  PERGUNTAS.forEach(function (p) {
    var v = r[p.chave];
    if (v !== null && v !== undefined && v !== '') {
      if (!Number.isInteger(v) || v < 1 || v > 5) {
        erros.push(p.rotulo + ': nota deve ser inteiro de 1 a 5.');
      }
    }
  });
  if (r.horasDormidas !== null && r.horasDormidas !== undefined && r.horasDormidas !== '') {
    if (!ehNumero(r.horasDormidas) || r.horasDormidas < 0 || r.horasDormidas > 24) {
      erros.push('Horas dormidas deve estar entre 0 e 24.');
    }
  }
  if (r.peso !== null && r.peso !== undefined && r.peso !== '') {
    if (!ehNumero(r.peso) || r.peso < 20 || r.peso > 400) {
      erros.push('Peso deve estar entre 20 e 400 kg.');
    }
  }
  if (r.atividade && ATIVIDADES.indexOf(r.atividade) === -1) {
    erros.push('Atividade inválida.');
  }
  if (r.observacoes && typeof r.observacoes !== 'string') {
    erros.push('Observações devem ser texto.');
  }
  return erros;
}

/* Normaliza um objeto qualquer para o formato do registro (ou null se inválido). */
function normalizarRegistro(obj) {
  if (!obj || typeof obj !== 'object') return null;
  var r = { data: obj.data };
  PERGUNTAS.forEach(function (p) {
    var v = obj[p.chave];
    r[p.chave] = (v === null || v === undefined || v === '') ? null : Number(v);
  });
  r.horasDormidas = (obj.horasDormidas === null || obj.horasDormidas === undefined || obj.horasDormidas === '')
    ? null : Number(obj.horasDormidas);
  r.peso = (obj.peso === null || obj.peso === undefined || obj.peso === '') ? null : Number(obj.peso);
  r.atividade = obj.atividade ? String(obj.atividade) : '';
  r.observacoes = obj.observacoes ? String(obj.observacoes).slice(0, 2000) : '';
  if (validarRegistro(r).length) return null;
  return r;
}

/* Valida o conteúdo de um backup JSON. Retorna {registros, erros}. */
function validarImportacao(dados) {
  var erros = [];
  var lista = null;
  if (Array.isArray(dados)) lista = dados;
  else if (dados && Array.isArray(dados.registros)) lista = dados.registros;
  else return { registros: [], erros: ['Arquivo não reconhecido: esperado JSON com lista de registros.'] };
  var vistos = {};
  var registros = [];
  lista.forEach(function (item, i) {
    var r = normalizarRegistro(item);
    if (!r) { erros.push('Item ' + (i + 1) + ' inválido e ignorado.'); return; }
    if (vistos[r.data]) { erros.push('Data duplicada no arquivo: ' + r.data + ' (mantida a primeira).'); return; }
    vistos[r.data] = true;
    registros.push(r);
  });
  registros.sort(function (a, b) { return a.data < b.data ? -1 : 1; });
  return { registros: registros, erros: erros };
}

/* Mescla importados nos existentes. modo: 'manter' | 'sobrescrever'. */
function mesclarRegistros(existentes, importados, modo) {
  var mapa = {};
  (existentes || []).forEach(function (r) { mapa[r.data] = r; });
  var adicionados = 0, sobrescritos = 0, ignorados = 0;
  (importados || []).forEach(function (r) {
    if (!mapa[r.data]) { mapa[r.data] = r; adicionados++; }
    else if (modo === 'sobrescrever') { mapa[r.data] = r; sobrescritos++; }
    else ignorados++;
  });
  var resultado = Object.keys(mapa).sort().map(function (k) { return mapa[k]; });
  return { registros: resultado, adicionados: adicionados, sobrescritos: sobrescritos, ignorados: ignorados };
}

/* ---- CSV ---- */
function escaparCSV(valor) {
  if (valor === null || valor === undefined) return '';
  var s = String(valor);
  if (/[";\n\r]/.test(s)) s = '"' + s.replace(/"/g, '""') + '"';
  return s;
}
function registrosParaCSV(registros) {
  var cabecalho = ['data'].concat(
    PERGUNTAS.map(function (p) { return p.chave; }),
    ['mediaGeral', 'horasDormidas', 'peso', 'atividade', 'observacoes']
  );
  var linhas = [cabecalho.join(';')];
  (registros || []).slice()
    .sort(function (a, b) { return a.data < b.data ? -1 : 1; })
    .forEach(function (r) {
      var mg = mediaGeralRegistro(r);
      var cols = [r.data].concat(
        PERGUNTAS.map(function (p) { return r[p.chave]; }),
        [mg === null ? '' : mg.toFixed(2).replace('.', ','),
         r.horasDormidas === null || r.horasDormidas === undefined ? '' : String(r.horasDormidas).replace('.', ','),
         r.peso === null || r.peso === undefined ? '' : String(r.peso).replace('.', ','),
         r.atividade || '', r.observacoes || '']
      );
      linhas.push(cols.map(escaparCSV).join(';'));
    });
  return '\uFEFF' + linhas.join('\r\n') + '\r\n';
}

function montarBackup(registros, agoraISO) {
  return {
    aplicativo: 'Meu Diário de Evolução',
    versao: 1,
    exportadoEm: agoraISO || new Date().toISOString(),
    totalRegistros: (registros || []).length,
    registros: (registros || []).slice().sort(function (a, b) { return a.data < b.data ? -1 : 1; })
  };
}

function fmt(v, casas) {
  if (!ehNumero(v)) return '—';
  return v.toFixed(casas === undefined ? 2 : casas).replace('.', ',');
}
function fmtSinal(v, casas) {
  if (!ehNumero(v)) return '—';
  var s = fmt(Math.abs(v), casas);
  return (v > 0 ? '+' : v < 0 ? '−' : '') + s;
}
function forcaCorrelacao(r) {
  if (!ehNumero(r)) return 'sem dados suficientes';
  var a = Math.abs(r);
  var forca = a < 0.2 ? 'muito fraca' : a < 0.4 ? 'fraca' : a < 0.6 ? 'moderada' : a < 0.8 ? 'forte' : 'muito forte';
  var sentido = r > 0 ? 'positiva' : r < 0 ? 'negativa' : 'nula';
  return forca + ' ' + sentido;
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    PERGUNTAS: PERGUNTAS, ATIVIDADES: ATIVIDADES,
    media: media, minimo: minimo, maximo: maximo,
    pearson: pearson, regressaoLinear: regressaoLinear,
    tendenciaMetades: tendenciaMetades, mediaGeralRegistro: mediaGeralRegistro,
    chaveData: chaveData, parseChave: parseChave, somarDias: somarDias,
    diferencaDias: diferencaDias, formatarDataBR: formatarDataBR,
    filtrarPeriodo: filtrarPeriodo, janelasComparacao: janelasComparacao,
    serieDe: serieDe, estatisticasSerie: estatisticasSerie,
    validarRegistro: validarRegistro, normalizarRegistro: normalizarRegistro,
    validarImportacao: validarImportacao, mesclarRegistros: mesclarRegistros,
    registrosParaCSV: registrosParaCSV, montarBackup: montarBackup,
    fmt: fmt, fmtSinal: fmtSinal, forcaCorrelacao: forcaCorrelacao
  };
}

/* ================= Parte do navegador ================= */
if (typeof window !== 'undefined' && typeof document !== 'undefined') {
(function () {
  'use strict';

  var DB_NOME = 'meu-diario-evolucao';
  var DB_VERSAO = 1;
  var STORE = 'registros';
  var registros = []; /* ordenados por data */
  var calAno, calMes; /* mês exibido no histórico (mes 0-11) */
  var promptInstalar = null;

  function $(id) { return document.getElementById(id); }
  function hojeChave() { return chaveData(new Date()); }
  function ontemChave() { return somarDias(hojeChave(), -1); }
  function escaparHTML(s) {
    return String(s === null || s === undefined ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  /* ---------- IndexedDB ---------- */
  function abrirDB() {
    return new Promise(function (resolve, reject) {
      var req = indexedDB.open(DB_NOME, DB_VERSAO);
      req.onupgradeneeded = function () {
        var db = req.result;
        if (!db.objectStoreNames.contains(STORE)) {
          db.createObjectStore(STORE, { keyPath: 'data' });
        }
      };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error); };
    });
  }
  function tx(modo) {
    return abrirDB().then(function (db) {
      return db.transaction(STORE, modo).objectStore(STORE);
    });
  }
  function promessaReq(req) {
    return new Promise(function (resolve, reject) {
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error); };
    });
  }
  function carregarRegistros() {
    return tx('readonly').then(function (store) {
      return promessaReq(store.getAll());
    }).then(function (lista) {
      registros = (lista || []).sort(function (a, b) { return a.data < b.data ? -1 : 1; });
      return registros;
    });
  }
  function salvarRegistroDB(r) {
    return tx('readwrite').then(function (store) { return promessaReq(store.put(r)); });
  }
  function excluirRegistroDB(data) {
    return tx('readwrite').then(function (store) { return promessaReq(store.delete(data)); });
  }
  function salvarVariosDB(lista) {
    return abrirDB().then(function (db) {
      return new Promise(function (resolve, reject) {
        var t = db.transaction(STORE, 'readwrite');
        var store = t.objectStore(STORE);
        lista.forEach(function (r) { store.put(r); });
        t.oncomplete = function () { resolve(); };
        t.onerror = function () { reject(t.error); };
      });
    });
  }
  function registroDe(data) {
    for (var i = 0; i < registros.length; i++) if (registros[i].data === data) return registros[i];
    return null;
  }

  /* ---------- Navegação por abas ---------- */
  function mostrarAba(nome) {
    document.querySelectorAll('.aba').forEach(function (s) {
      s.classList.toggle('ativa', s.id === 'aba-' + nome);
    });
    document.querySelectorAll('.abas button').forEach(function (b) {
      b.classList.toggle('ativa', b.getAttribute('data-aba') === nome);
    });
    if (nome === 'graficos') renderGraficos();
    if (nome === 'historico') renderCalendario();
    if (nome === 'analise') renderAnalise();
    if (nome === 'backup') renderBackup();
    if (nome === 'inicio') renderInicio();
    window.scrollTo(0, 0);
  }
  document.querySelectorAll('.abas button').forEach(function (b) {
    b.addEventListener('click', function () { mostrarAba(b.getAttribute('data-aba')); });
  });

  /* ---------- Início ---------- */
  function renderInicio() {
    var agora = new Date();
    var hora = agora.getHours();
    $('saudacao').textContent = hora < 12 ? 'Bom dia, Rodolfo!' : hora < 18 ? 'Boa tarde, Rodolfo!' : 'Boa noite, Rodolfo!';
    $('data-hoje').textContent = agora.toLocaleDateString('pt-BR', {
      weekday: 'long', day: 'numeric', month: 'long', year: 'numeric'
    });
    var ontem = ontemChave();
    var reg = registroDe(ontem);
    if (reg) {
      $('status-ontem').innerHTML = '✅ Questionário de ontem (' + formatarDataBR(ontem) +
        ') já preenchido. Média geral do dia: <strong>' + fmt(mediaGeralRegistro(reg)) + '</strong>.';
      $('btn-preencher').textContent = 'Ver / editar registro de ontem';
    } else {
      $('status-ontem').innerHTML = '📝 O questionário de ontem (' + formatarDataBR(ontem) + ') ainda não foi preenchido.';
      $('btn-preencher').textContent = 'Preencher questionário de ontem';
    }
    var fim = hojeChave();
    var ultimos7 = filtrarPeriodo(registros, somarDias(fim, -6), fim);
    var itens = [
      { rotulo: 'Média geral', chave: 'mediaGeral' },
      { rotulo: 'Humor', chave: 'humor' },
      { rotulo: 'Sono (qualidade)', chave: 'qualidadeSono' },
      { rotulo: 'Horas dormidas', chave: 'horasDormidas' },
      { rotulo: 'Atividade física', chave: 'atividadeFisica' },
      { rotulo: 'Peso (kg)', chave: 'peso' }
    ];
    $('resumo-indicadores').innerHTML = itens.map(function (it) {
      var st = estatisticasSerie(ultimos7, it.chave);
      var valor = it.chave === 'peso'
        ? (function () {
            var pesos = serieDe(ultimos7, 'peso').filter(ehNumero);
            return pesos.length ? fmt(pesos[pesos.length - 1], 1) : '—';
          })()
        : fmt(st.media, it.chave === 'horasDormidas' ? 1 : 2);
      return '<div class="indicador"><div class="valor">' + valor + '</div>' +
        '<div class="rotulo">' + it.rotulo + '</div></div>';
    }).join('');
    $('resumo-nota').textContent = ultimos7.length
      ? 'Baseado em ' + ultimos7.length + ' registro(s) nos últimos 7 dias. Total no diário: ' + registros.length + '.'
      : 'Nenhum registro ainda. Preencha o primeiro questionário para começar seu histórico.';
    atualizarStatusNotificacao();
  }
  $('btn-preencher').addEventListener('click', function () {
    abrirFormulario(ontemChave());
    mostrarAba('registrar');
  });

  /* ---------- Formulário ---------- */
  var ESCALA = ['Muito ruim', 'Ruim', 'Regular', 'Bom', 'Excelente'];
  function montarPerguntas() {
    $('perguntas').innerHTML = PERGUNTAS.map(function (p) {
      var opcoes = ESCALA.map(function (rotulo, i) {
        var v = i + 1;
        return '<label><input type="radio" name="q-' + p.chave + '" value="' + v + '">' +
          '<span class="opcao"><b>' + v + '</b>' + rotulo + '</span></label>';
      }).join('');
      return '<fieldset class="pergunta"><legend>' + p.rotulo + '</legend>' +
        '<div class="escala">' + opcoes + '</div></fieldset>';
    }).join('');
  }
  function lerNumero(id) {
    var v = $(id).value.trim().replace(',', '.');
    return v === '' ? null : Number(v);
  }
  function abrirFormulario(data) {
    $('campo-data').value = data;
    preencherFormulario(data);
  }
  function preencherFormulario(data) {
    var r = registroDe(data);
    PERGUNTAS.forEach(function (p) {
      document.querySelectorAll('input[name="q-' + p.chave + '"]').forEach(function (input) {
        input.checked = !!r && r[p.chave] === Number(input.value);
      });
    });
    $('campo-horas').value = r && ehNumero(r.horasDormidas) ? r.horasDormidas : '';
    $('campo-peso').value = r && ehNumero(r.peso) ? r.peso : '';
    $('campo-atividade').value = r ? (r.atividade || '') : '';
    $('campo-obs').value = r ? (r.observacoes || '') : '';
    $('btn-excluir').hidden = !r;
    $('form-erro').textContent = '';
    $('form-sucesso').textContent = '';
    $('nota-data').textContent = r
      ? 'Já existe registro em ' + formatarDataBR(data) + ' — salvar atualiza este dia (sem duplicar).'
      : 'Novo registro para ' + formatarDataBR(data) + '.';
  }
  $('campo-data').addEventListener('change', function () {
    if (parseChave(this.value)) preencherFormulario(this.value);
  });
  $('form-registro').addEventListener('submit', function (ev) {
    ev.preventDefault();
    var data = $('campo-data').value;
    var r = { data: data };
    var faltando = [];
    PERGUNTAS.forEach(function (p) {
      var sel = document.querySelector('input[name="q-' + p.chave + '"]:checked');
      r[p.chave] = sel ? Number(sel.value) : null;
      if (!sel) faltando.push(p.rotulo);
    });
    r.horasDormidas = lerNumero('campo-horas');
    r.peso = lerNumero('campo-peso');
    r.atividade = $('campo-atividade').value;
    r.observacoes = $('campo-obs').value.trim();
    var erros = validarRegistro(r);
    if (faltando.length) erros.unshift('Responda todas as notas de 1 a 5. Faltando: ' + faltando.join(', ') + '.');
    if (erros.length) {
      $('form-erro').textContent = erros.join(' ');
      $('form-sucesso').textContent = '';
      return;
    }
    salvarRegistroDB(r).then(carregarRegistros).then(function () {
      $('form-erro').textContent = '';
      $('form-sucesso').textContent = '✅ Registro de ' + formatarDataBR(data) + ' salvo neste aparelho.';
      preencherFormulario(data);
      $('form-sucesso').textContent = '✅ Registro de ' + formatarDataBR(data) + ' salvo neste aparelho.';
      renderInicio();
    }).catch(function (e) {
      $('form-erro').textContent = 'Erro ao salvar: ' + (e && e.message ? e.message : e);
    });
  });
  $('btn-excluir').addEventListener('click', function () {
    var data = $('campo-data').value;
    if (!registroDe(data)) return;
    if (!window.confirm('Excluir o registro de ' + formatarDataBR(data) + '? Isso não pode ser desfeito.')) return;
    excluirRegistroDB(data).then(carregarRegistros).then(function () {
      preencherFormulario(data);
      $('form-sucesso').textContent = 'Registro excluído.';
      renderInicio();
    });
  });

  /* ---------- Gráficos (canvas próprio, sem bibliotecas) ---------- */
  var CORES = ['#2dd4a8', '#f5c86b', '#7ab8ff', '#ff9d8a', '#c39bff'];
  var GRAFICOS = [
    { titulo: 'Média geral', series: [{ chave: 'mediaGeral', rotulo: 'Média geral' }], min: 1, max: 5 },
    { titulo: 'Humor', series: [{ chave: 'humor', rotulo: 'Humor' }], min: 1, max: 5 },
    { titulo: 'Disposição física e mental', series: [
      { chave: 'disposicaoFisica', rotulo: 'Física' },
      { chave: 'disposicaoMental', rotulo: 'Mental' }], min: 1, max: 5 },
    { titulo: 'Sono: qualidade e horas', series: [
      { chave: 'qualidadeSono', rotulo: 'Qualidade (1–5)' },
      { chave: 'horasDormidas', rotulo: 'Horas dormidas' }], min: null, max: null },
    { titulo: 'Consumo de água', series: [{ chave: 'consumoAgua', rotulo: 'Água' }], min: 1, max: 5 },
    { titulo: 'Alimentação', series: [{ chave: 'alimentacao', rotulo: 'Alimentação' }], min: 1, max: 5 },
    { titulo: 'Atividade física', series: [{ chave: 'atividadeFisica', rotulo: 'Atividade física' }], min: 1, max: 5 },
    { titulo: 'Financeiro', series: [
      { chave: 'controleGastos', rotulo: 'Controle dos gastos' },
      { chave: 'resultadoFinanceiro', rotulo: 'Resultado financeiro' }], min: 1, max: 5 },
    { titulo: 'Desempenho profissional', series: [
      { chave: 'trabalhoPrincipal', rotulo: 'Trabalho principal' },
      { chave: 'trabalhoExtra', rotulo: 'Trabalho extra' }], min: 1, max: 5 },
    { titulo: 'Evolução do peso (kg)', series: [{ chave: 'peso', rotulo: 'Peso' }], min: null, max: null }
  ];

  function periodoSelecionado() {
    var tipo = $('graf-periodo').value;
    var hoje = hojeChave();
    if (tipo === 'mes') {
      var v = $('graf-mes').value; /* YYYY-MM */
      if (!/^\d{4}-\d{2}$/.test(v || '')) v = hoje.slice(0, 7);
      var ano = +v.slice(0, 4), mes = +v.slice(5, 7);
      var ultimo = new Date(ano, mes, 0).getDate();
      return {
        inicio: v + '-01', fim: v + '-' + String(ultimo).padStart(2, '0'),
        rotulo: 'Mês de ' + v.split('-').reverse().join('/'),
        anterior: (function () {
          var d = new Date(ano, mes - 2, 1);
          var chave = chaveData(d).slice(0, 7);
          var ult = new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate();
          return { inicio: chave + '-01', fim: chave + '-' + String(ult).padStart(2, '0') };
        })()
      };
    }
    if (tipo === 'ano') {
      var anoSel = parseInt($('graf-ano').value, 10) || new Date().getFullYear();
      return {
        inicio: anoSel + '-01-01', fim: anoSel + '-12-31',
        rotulo: 'Ano de ' + anoSel,
        anterior: { inicio: (anoSel - 1) + '-01-01', fim: (anoSel - 1) + '-12-31' }
      };
    }
    var dias = parseInt(tipo, 10);
    var j = janelasComparacao(hoje, dias);
    return {
      inicio: j.atual.inicio, fim: j.atual.fim,
      rotulo: 'Últimos ' + dias + ' dias',
      anterior: j.anterior
    };
  }

  function desenharGrafico(canvas, regs, def) {
    var dpr = window.devicePixelRatio || 1;
    var largura = canvas.clientWidth || 320;
    var altura = 220;
    canvas.width = largura * dpr;
    canvas.height = altura * dpr;
    var ctx = canvas.getContext('2d');
    ctx.scale(dpr, dpr);
    ctx.clearRect(0, 0, largura, altura);
    var margem = { esq: 34, dir: 10, topo: 12, baixo: 26 };
    var w = largura - margem.esq - margem.dir;
    var h = altura - margem.topo - margem.baixo;

    var todasSeries = def.series.map(function (s) { return serieDe(regs, s.chave); });
    var valores = [];
    todasSeries.forEach(function (s) { s.forEach(function (v) { if (ehNumero(v)) valores.push(v); }); });
    ctx.font = '11px system-ui, sans-serif';
    if (!valores.length) {
      ctx.fillStyle = '#a9c6bf';
      ctx.fillText('Sem dados neste período.', margem.esq, altura / 2);
      return;
    }
    var ymin = def.min !== null ? def.min : Math.floor(minimo(valores) - 1);
    var ymax = def.max !== null ? def.max : Math.ceil(maximo(valores) + 1);
    if (ymax <= ymin) ymax = ymin + 1;
    function X(i) { return margem.esq + (regs.length <= 1 ? w / 2 : (i / (regs.length - 1)) * w); }
    function Y(v) { return margem.topo + h - ((v - ymin) / (ymax - ymin)) * h; }

    /* grade + eixo Y */
    ctx.strokeStyle = 'rgba(255,255,255,.12)';
    ctx.fillStyle = '#a9c6bf';
    for (var g = 0; g <= 4; g++) {
      var v = ymin + (ymax - ymin) * g / 4;
      var y = Y(v);
      ctx.beginPath(); ctx.moveTo(margem.esq, y); ctx.lineTo(margem.esq + w, y); ctx.stroke();
      ctx.fillText(fmt(v, (ymax - ymin) <= 5 ? 0 : 1), 4, y + 4);
    }
    /* datas extremas */
    if (regs.length) {
      ctx.fillText(formatarDataBR(regs[0].data).slice(0, 5), margem.esq, altura - 8);
      var ult = formatarDataBR(regs[regs.length - 1].data).slice(0, 5);
      ctx.fillText(ult, margem.esq + w - ctx.measureText(ult).width, altura - 8);
    }
    todasSeries.forEach(function (serie, si) {
      ctx.strokeStyle = CORES[si % CORES.length];
      ctx.fillStyle = CORES[si % CORES.length];
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      var desenhando = false;
      serie.forEach(function (v, i) {
        if (!ehNumero(v)) { desenhando = false; return; }
        if (!desenhando) { ctx.moveTo(X(i), Y(v)); desenhando = true; }
        else ctx.lineTo(X(i), Y(v));
      });
      ctx.stroke();
      serie.forEach(function (v, i) {
        if (!ehNumero(v)) return;
        ctx.beginPath(); ctx.arc(X(i), Y(v), 3, 0, Math.PI * 2); ctx.fill();
      });
    });
  }

  function textoTendencia(t) {
    if (!t) return 'dados insuficientes';
    if (Math.abs(t.diferenca) < 0.15) return 'estável (' + fmtSinal(t.diferenca) + ')';
    return (t.diferenca > 0 ? 'subindo ' : 'caindo ') + fmtSinal(t.diferenca) +
      ' (2ª metade vs 1ª metade)';
  }

  function renderGraficos() {
    var per = periodoSelecionado();
    $('wrap-mes').hidden = $('graf-periodo').value !== 'mes';
    $('wrap-ano').hidden = $('graf-periodo').value !== 'ano';
    var regs = filtrarPeriodo(registros, per.inicio, per.fim);
    var regsAnt = filtrarPeriodo(registros, per.anterior.inicio, per.anterior.fim);
    $('graf-resumo-periodo').textContent = per.rotulo + ': ' + formatarDataBR(per.inicio) +
      ' a ' + formatarDataBR(per.fim) + ' · ' + regs.length + ' registro(s). ' +
      'Comparação com o período anterior equivalente (' + formatarDataBR(per.anterior.inicio) +
      ' a ' + formatarDataBR(per.anterior.fim) + ', ' + regsAnt.length + ' registro(s)).';

    $('graficos').innerHTML = GRAFICOS.map(function (def, gi) {
      var legenda = def.series.map(function (s, si) {
        return '<span><i style="background:' + CORES[si % CORES.length] + '"></i>' + s.rotulo + '</span>';
      }).join('');
      var stats = def.series.map(function (s) {
        var st = estatisticasSerie(regs, s.chave);
        var stAnt = estatisticasSerie(regsAnt, s.chave);
        var comp = (ehNumero(st.media) && ehNumero(stAnt.media))
          ? fmtSinal(st.media - stAnt.media) + ' vs período anterior (média ' + fmt(stAnt.media) + ', n=' + stAnt.n + ')'
          : 'sem base de comparação';
        return '<div><b>' + s.rotulo + '</b>Média: ' + fmt(st.media) + ' (n=' + st.n + ')<br>' +
          'Mín: ' + fmt(st.minimo, 1) + ' · Máx: ' + fmt(st.maximo, 1) + '<br>' +
          'Tendência: ' + textoTendencia(st.tendencia) + '<br>' + comp + '</div>';
      }).join('');
      return '<div class="card"><h2>' + def.titulo + '</h2>' +
        '<div class="legenda">' + legenda + '</div>' +
        '<canvas class="grafico" id="graf-' + gi + '" role="img" aria-label="Gráfico: ' + def.titulo + '"></canvas>' +
        '<div class="stats">' + stats + '</div></div>';
    }).join('');
    GRAFICOS.forEach(function (def, gi) {
      desenharGrafico($('graf-' + gi), regs, def);
    });
  }
  ['graf-periodo', 'graf-mes', 'graf-ano'].forEach(function (id) {
    $(id).addEventListener('change', renderGraficos);
  });

  /* ---------- Histórico / calendário ---------- */
  function renderCalendario() {
    var nomesMes = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho',
      'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
    $('cal-titulo').textContent = nomesMes[calMes] + ' de ' + calAno;
    var primeiro = new Date(calAno, calMes, 1);
    var diasNoMes = new Date(calAno, calMes + 1, 0).getDate();
    var inicioSemana = primeiro.getDay();
    var hoje = hojeChave();
    var html = '';
    for (var i = 0; i < inicioSemana; i++) html += '<span class="dia vazio"></span>';
    var preenchidos = 0, faltantes = 0;
    for (var d = 1; d <= diasNoMes; d++) {
      var chave = calAno + '-' + String(calMes + 1).padStart(2, '0') + '-' + String(d).padStart(2, '0');
      var reg = registroDe(chave);
      var futuro = chave > hoje;
      var classes = 'dia' + (reg ? ' preenchido' : futuro ? ' futuro' : ' faltante') +
        (chave === hoje ? ' hoje' : '');
      var marca = reg ? '● ' + fmt(mediaGeralRegistro(reg), 1) : futuro ? '' : '○';
      if (reg) preenchidos++; else if (!futuro) faltantes++;
      html += '<button type="button" class="' + classes + '" data-data="' + chave + '" ' +
        'aria-label="' + formatarDataBR(chave) + (reg ? ', preenchido' : ', sem registro') + '">' +
        d + '<span class="marca">' + marca + '</span></button>';
    }
    $('calendario').innerHTML = html;
    $('hist-resumo').textContent = 'Neste mês: ' + preenchidos + ' dia(s) preenchido(s), ' +
      faltantes + ' sem registro até hoje. Total no diário: ' + registros.length + ' registro(s).';
    document.querySelectorAll('#calendario .dia[data-data]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        abrirFormulario(btn.getAttribute('data-data'));
        mostrarAba('registrar');
      });
    });
  }
  $('cal-anterior').addEventListener('click', function () {
    calMes--; if (calMes < 0) { calMes = 11; calAno--; } renderCalendario();
  });
  $('cal-proximo').addEventListener('click', function () {
    calMes++; if (calMes > 11) { calMes = 0; calAno++; } renderCalendario();
  });

  /* ---------- Análise local ---------- */
  function paresDe(regs, chaveX, chaveY) {
    return regs.map(function (r) {
      var x = chaveX === 'mediaGeral' ? mediaGeralRegistro(r) : r[chaveX];
      var y = chaveY === 'mediaGeral' ? mediaGeralRegistro(r) : r[chaveY];
      return [ehNumero(x) ? x : null, ehNumero(y) ? y : null];
    }).filter(function (p) { return p[0] !== null && p[1] !== null; });
  }
  function blocoCorrelacao(titulo, regs, chaveX, chaveY, leitura) {
    var pares = paresDe(regs, chaveX, chaveY);
    var r = pearson(pares);
    if (r === null) {
      return '<h3>' + titulo + '</h3><p>Dados insuficientes para calcular ' +
        '(n=' + pares.length + '; são necessários pelo menos 3 dias com os dois indicadores, ' +
        'e o ideal é bem mais para a leitura ser confiável).</p>';
    }
    return '<h3>' + titulo + '</h3><p>Correlação ' + forcaCorrelacao(r) +
      ' (r = ' + fmt(r) + ', n=' + pares.length + ' dias). ' + leitura(r) +
      ' Lembre: correlação não prova causa.</p>';
  }

  function renderAnalise() {
    var el = $('analise-conteudo');
    var n = registros.length;
    if (n < 3) {
      el.innerHTML = '<p>Dados insuficientes para analisar (n=' + n + ' registro(s)). ' +
        'Preencha alguns dias seguidos e volte aqui: com 7+ dias já aparecem tendências iniciais, ' +
        'e com 30+ dias as correlações ficam bem mais confiáveis.</p>';
      renderRelatorio($('rel-semanal'), 7, 'semana');
      renderRelatorio($('rel-mensal'), 30, 'mês');
      return;
    }
    var html = '';
    /* Melhores e piores dias */
    var comMedia = registros.map(function (r) {
      return { data: r.data, media: mediaGeralRegistro(r) };
    }).filter(function (x) { return ehNumero(x.media); })
      .sort(function (a, b) { return b.media - a.media; });
    var melhores = comMedia.slice(0, 3);
    var piores = comMedia.slice(-3).reverse();
    html += '<h3>Melhores dias (média geral)</h3><ul class="compacto">' +
      melhores.map(function (x) {
        return '<li>' + formatarDataBR(x.data) + ' — média ' + fmt(x.media) + '</li>';
      }).join('') + '</ul>';
    html += '<h3>Piores dias (média geral)</h3><ul class="compacto">' +
      piores.map(function (x) {
        return '<li>' + formatarDataBR(x.data) + ' — média ' + fmt(x.media) + '</li>';
      }).join('') + '</ul>';
    html += '<p class="nota">Base: n=' + comMedia.length + ' dias com notas preenchidas.</p>';

    /* Hábitos melhorando / piorando: últimos 14 dias vs 14 anteriores */
    var hoje = hojeChave();
    var j = janelasComparacao(hoje, 14);
    var recentes = filtrarPeriodo(registros, j.atual.inicio, j.atual.fim);
    var anteriores = filtrarPeriodo(registros, j.anterior.inicio, j.anterior.fim);
    html += '<h3>Hábitos: últimos 14 dias vs 14 dias anteriores</h3>';
    if (recentes.length < 3 || anteriores.length < 3) {
      html += '<p>Dados insuficientes para comparar períodos ' +
        '(últimos 14 dias: n=' + recentes.length + '; 14 anteriores: n=' + anteriores.length +
        '; mínimo de 3 em cada para uma leitura inicial).</p>';
    } else {
      var linhas = PERGUNTAS.map(function (p) {
        var a = estatisticasSerie(recentes, p.chave);
        var b = estatisticasSerie(anteriores, p.chave);
        var dif = (ehNumero(a.media) && ehNumero(b.media)) ? a.media - b.media : null;
        var sinal = dif === null ? '—' : Math.abs(dif) < 0.15 ? '➖ estável' :
          dif > 0 ? '📈 melhorando' : '📉 piorando';
        return { rotulo: p.rotulo, atual: a.media, anterior: b.media, dif: dif, sinal: sinal };
      }).sort(function (x, y) { return (y.dif || 0) - (x.dif || 0); });
      html += '<table class="tabela"><tr><th>Indicador</th><th>14d anteriores</th><th>Últimos 14d</th><th>Variação</th></tr>' +
        linhas.map(function (l) {
          return '<tr><td>' + l.rotulo + '</td><td>' + fmt(l.anterior) + '</td><td>' + fmt(l.atual) +
            '</td><td>' + fmtSinal(l.dif) + ' ' + l.sinal + '</td></tr>';
        }).join('') + '</table>' +
        '<p class="nota">Base: n=' + recentes.length + ' dias recentes e n=' + anteriores.length +
        ' dias anteriores. Variações menores que 0,15 são tratadas como estabilidade.</p>';
    }

    /* Correlações */
    html += blocoCorrelacao('Sono × disposição', registros, 'qualidadeSono', 'disposicaoFisica',
      function (r) {
        return r > 0.2 ? 'Nos dias em que você avaliou o sono melhor, a disposição física também tendeu a ser maior.'
          : r < -0.2 ? 'Curiosamente, sono melhor veio junto de disposição física menor nos seus registros — pode ser coincidência ou outro fator.'
          : 'Não aparece relação clara entre qualidade do sono e disposição física nos seus dias.';
      });
    html += blocoCorrelacao('Horas dormidas × disposição mental', registros, 'horasDormidas', 'disposicaoMental',
      function (r) {
        return r > 0.2 ? 'Dormir mais horas veio junto de disposição mental maior.'
          : r < -0.2 ? 'Dormir mais horas veio junto de disposição mental menor nos registros.'
          : 'Não aparece relação clara entre horas dormidas e disposição mental.';
      });
    html += blocoCorrelacao('Atividade física × humor', registros, 'atividadeFisica', 'humor',
      function (r) {
        return r > 0.2 ? 'Nos dias com mais atividade física, o humor tendeu a ser melhor.'
          : r < -0.2 ? 'Nos dias com mais atividade física, o humor tendeu a ser pior nos registros.'
          : 'Não aparece relação clara entre atividade física e humor.';
      });
    /* Alimentação × variação de peso (peso do dia seguinte − peso do dia) */
    var paresPeso = [];
    for (var i = 0; i + 1 < registros.length; i++) {
      var a1 = registros[i], b1 = registros[i + 1];
      if (ehNumero(a1.alimentacao) && ehNumero(a1.peso) && ehNumero(b1.peso) &&
          diferencaDias(a1.data, b1.data) === 1) {
        paresPeso.push([a1.alimentacao, b1.peso - a1.peso]);
      }
    }
    var rPeso = pearson(paresPeso);
    html += '<h3>Alimentação × variação de peso</h3>';
    if (rPeso === null) {
      html += '<p>Dados insuficientes (n=' + paresPeso.length + ' pares de dias consecutivos com ' +
        'alimentação e peso). Registre o peso com frequência para esta leitura existir. ' +
        'Peso varia muito de um dia para outro (água, horário), então trate qualquer sinal com cautela.</p>';
    } else {
      html += '<p>Correlação ' + forcaCorrelacao(rPeso) + ' (r = ' + fmt(rPeso) + ', n=' + paresPeso.length +
        ' pares de dias consecutivos) entre a nota de alimentação e a variação de peso até o dia seguinte. ' +
        'Peso diário oscila por água e horário da pesagem; correlação não prova causa.</p>';
    }
    /* Peso: tendência geral */
    var pesos = registros.filter(function (r) { return ehNumero(r.peso); });
    if (pesos.length >= 2) {
      var primeiroPeso = pesos[0], ultimoPeso = pesos[pesos.length - 1];
      html += '<p>Peso: de ' + fmt(primeiroPeso.peso, 1) + ' kg (' + formatarDataBR(primeiroPeso.data) +
        ') para ' + fmt(ultimoPeso.peso, 1) + ' kg (' + formatarDataBR(ultimoPeso.data) + '), variação de ' +
        fmtSinal(ultimoPeso.peso - primeiroPeso.peso, 1) + ' kg em ' + pesos.length + ' pesagens.</p>';
    }

    /* Desempenho profissional */
    html += '<h3>Desempenho profissional</h3>';
    ['trabalhoPrincipal', 'trabalhoExtra'].forEach(function (chave) {
      var rotulo = chave === 'trabalhoPrincipal' ? 'Trabalho principal' : 'Trabalho extra';
      var st = estatisticasSerie(registros, chave);
      html += '<p>' + rotulo + ': média ' + fmt(st.media) + ' (n=' + st.n + '), tendência ' +
        textoTendencia(st.tendencia) + '.</p>';
    });

    /* Pontos de atenção */
    html += '<h3>Pontos que merecem atenção</h3>';
    var atencao = [];
    PERGUNTAS.forEach(function (p) {
      var stRec = estatisticasSerie(recentes.length >= 3 ? recentes : registros, p.chave);
      var stAnt = estatisticasSerie(anteriores, p.chave);
      if (ehNumero(stRec.media) && stRec.media < 2.5) {
        atencao.push(p.rotulo + ' com média baixa (' + fmt(stRec.media) + ', n=' + stRec.n + ').');
      } else if (ehNumero(stRec.media) && ehNumero(stAnt.media) && stRec.media - stAnt.media <= -0.5) {
        atencao.push(p.rotulo + ' em queda: de ' + fmt(stAnt.media) + ' para ' + fmt(stRec.media) +
          ' (' + fmtSinal(stRec.media - stAnt.media) + ').');
      }
    });
    /* Dias faltantes recentes */
    var faltantes7 = 0;
    for (var d = 1; d <= 7; d++) if (!registroDe(somarDias(hoje, -d))) faltantes7++;
    if (faltantes7 >= 3) {
      atencao.push('Constância: ' + faltantes7 + ' dos últimos 7 dias sem registro — sem dados, a análise perde força.');
    }
    html += atencao.length
      ? '<ul class="compacto">' + atencao.map(function (t) { return '<li>' + escaparHTML(t) + '</li>'; }).join('') + '</ul>'
      : '<p>Nenhum ponto crítico detectado nos seus registros até aqui. Continue registrando para a análise ficar mais precisa.</p>';

    el.innerHTML = html;
    renderRelatorio($('rel-semanal'), 7, 'semana');
    renderRelatorio($('rel-mensal'), 30, 'mês');
  }

  function renderRelatorio(el, dias, nomePeriodo) {
    var hoje = hojeChave();
    var j = janelasComparacao(hoje, dias);
    var regs = filtrarPeriodo(registros, j.atual.inicio, j.atual.fim);
    var regsAnt = filtrarPeriodo(registros, j.anterior.inicio, j.anterior.fim);
    if (!regs.length) {
      el.innerHTML = '<p>Sem registros nos últimos ' + dias + ' dias — relatório indisponível.</p>';
      return;
    }
    var mg = estatisticasSerie(regs, 'mediaGeral');
    var mgAnt = estatisticasSerie(regsAnt, 'mediaGeral');
    var comp = (ehNumero(mg.media) && ehNumero(mgAnt.media))
      ? ' Contra o período anterior equivalente (média ' + fmt(mgAnt.media) + ', n=' + mgAnt.n +
        '), variação de ' + fmtSinal(mg.media - mgAnt.media) + '.'
      : ' Sem período anterior suficiente para comparar.';
    var destaques = PERGUNTAS.map(function (p) {
      return { rotulo: p.rotulo, st: estatisticasSerie(regs, p.chave) };
    }).filter(function (x) { return ehNumero(x.st.media); })
      .sort(function (a, b) { return b.st.media - a.st.media; });
    var melhor = destaques[0], pior = destaques[destaques.length - 1];
    var pesos = serieDe(regs, 'peso').filter(ehNumero);
    var textoPeso = pesos.length >= 2
      ? ' Peso no período: de ' + fmt(pesos[0], 1) + ' kg para ' + fmt(pesos[pesos.length - 1], 1) +
        ' kg (' + fmtSinal(pesos[pesos.length - 1] - pesos[0], 1) + ' kg, n=' + pesos.length + ' pesagens).'
      : '';
    el.innerHTML = '<p>Últimos ' + dias + ' dias (' + formatarDataBR(j.atual.inicio) + ' a ' +
      formatarDataBR(j.atual.fim) + '), n=' + regs.length + ' registro(s). Média geral: <strong>' +
      fmt(mg.media) + '</strong>.' + comp + '</p>' +
      (melhor ? '<p>Indicador mais forte do(a) ' + nomePeriodo + ': ' + melhor.rotulo +
        ' (' + fmt(melhor.st.media) + '). Mais fraco: ' + pior.rotulo + ' (' + fmt(pior.st.media) + ').</p>' : '') +
      '<p>Tendência da média geral: ' + textoTendencia(mg.tendencia) + '.' + textoPeso + '</p>';
  }

  /* ---------- Backup ---------- */
  var CHAVE_ULTIMO_BACKUP = 'diario-ultimo-backup';
  function baixarArquivo(nome, conteudo, tipo) {
    var blob = new Blob([conteudo], { type: tipo });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = nome;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 5000);
  }
  function marcarBackupFeito() {
    try { localStorage.setItem(CHAVE_ULTIMO_BACKUP, hojeChave()); } catch (e) { /* sem localStorage */ }
  }
  function renderBackup() {
    var ultimo = null;
    try { ultimo = localStorage.getItem(CHAVE_ULTIMO_BACKUP); } catch (e) { /* idem */ }
    var alerta = $('backup-alerta');
    if (ultimo && parseChave(ultimo)) {
      var dias = diferencaDias(ultimo, hojeChave());
      $('backup-status').textContent = 'Último backup exportado: ' + formatarDataBR(ultimo) +
        ' (há ' + dias + ' dia(s)).';
      if (dias > 30) {
        alerta.hidden = false;
        alerta.textContent = '⚠️ Já passou de 30 dias desde o último backup. Exporte o JSON agora para não correr risco de perder seu histórico.';
      } else alerta.hidden = true;
    } else {
      $('backup-status').textContent = 'Nenhum backup exportado ainda neste aparelho.';
      alerta.hidden = registros.length === 0;
      if (registros.length) {
        alerta.textContent = '⚠️ Você já tem ' + registros.length + ' registro(s) e nenhum backup. Exporte o JSON e guarde em local seguro.';
      }
    }
    $('dados-resumo').textContent = registros.length
      ? registros.length + ' registro(s), de ' + formatarDataBR(registros[0].data) + ' a ' +
        formatarDataBR(registros[registros.length - 1].data) + ', guardados somente neste aparelho.'
      : 'Nenhum registro ainda.';
  }
  $('btn-export-json').addEventListener('click', function () {
    baixarArquivo('meu-diario-evolucao-backup-' + hojeChave() + '.json',
      JSON.stringify(montarBackup(registros), null, 2), 'application/json');
    marcarBackupFeito();
    $('backup-sucesso').textContent = '✅ Backup JSON exportado com ' + registros.length + ' registro(s). Guarde o arquivo em local seguro.';
    $('backup-erro').textContent = '';
    renderBackup();
  });
  $('btn-export-csv').addEventListener('click', function () {
    baixarArquivo('meu-diario-evolucao-' + hojeChave() + '.csv',
      registrosParaCSV(registros), 'text/csv;charset=utf-8');
    $('backup-sucesso').textContent = '✅ CSV exportado com ' + registros.length + ' registro(s) (abre no Excel/Planilhas).';
    $('backup-erro').textContent = '';
  });
  $('btn-import').addEventListener('click', function () {
    var input = $('campo-import');
    $('backup-erro').textContent = '';
    $('backup-sucesso').textContent = '';
    if (!input.files || !input.files.length) {
      $('backup-erro').textContent = 'Selecione primeiro o arquivo JSON do backup.';
      return;
    }
    var modo = document.querySelector('input[name="import-modo"]:checked').value;
    input.files[0].text().then(function (texto) {
      var dados;
      try { dados = JSON.parse(texto); }
      catch (e) { throw new Error('O arquivo não é um JSON válido.'); }
      var validado = validarImportacao(dados);
      if (!validado.registros.length) {
        throw new Error('Nenhum registro válido no arquivo. ' + validado.erros.join(' '));
      }
      var resultado = mesclarRegistros(registros, validado.registros, modo);
      var paraSalvar = resultado.registros.filter(function (r) {
        var atual = registroDe(r.data);
        return !atual || JSON.stringify(atual) !== JSON.stringify(r);
      });
      return salvarVariosDB(paraSalvar).then(carregarRegistros).then(function () {
        $('backup-sucesso').textContent = '✅ Importação concluída: ' + resultado.adicionados +
          ' adicionado(s), ' + resultado.sobrescritos + ' sobrescrito(s), ' + resultado.ignorados +
          ' duplicado(s) ignorado(s). Total agora: ' + registros.length + ' registro(s).' +
          (validado.erros.length ? ' Avisos: ' + validado.erros.join(' ') : '');
        renderBackup();
        renderInicio();
      });
    }).catch(function (e) {
      $('backup-erro').textContent = 'Erro na importação: ' + (e && e.message ? e.message : e) +
        ' Nenhum dado foi alterado.';
    });
  });

  /* ---------- Notificações (lembrete local às 9h) ---------- */
  var timerLembrete = null;
  function atualizarStatusNotificacao() {
    var el = $('status-notificacao');
    if (!('Notification' in window)) {
      el.textContent = 'Este navegador não suporta notificações. Use um alarme diário às 9h.';
      return;
    }
    if (Notification.permission === 'granted') {
      el.textContent = 'Notificações ativadas. Com o app aberto, o lembrete das 9h está agendado. ' +
        'Com o app totalmente fechado, o Android pode não entregar — mantenha também um alarme às 9h.';
    } else if (Notification.permission === 'denied') {
      el.textContent = 'Notificações bloqueadas para este app. Para reativar: Configurações do Android > Apps > Chrome (ou o app instalado) > Notificações. Alternativa: alarme diário às 9h.';
    } else {
      el.textContent = 'Notificações ainda não ativadas.';
    }
  }
  function agendarLembrete9h() {
    if (!('Notification' in window) || Notification.permission !== 'granted') return;
    if (timerLembrete) clearTimeout(timerLembrete);
    var agora = new Date();
    var alvo = new Date(agora.getFullYear(), agora.getMonth(), agora.getDate(), 9, 0, 0);
    if (alvo <= agora) alvo.setDate(alvo.getDate() + 1);
    var espera = alvo - agora;
    /* setTimeout tem limite prático; reagenda ao acordar e confere a hora. */
    timerLembrete = setTimeout(function () {
      var agora2 = new Date();
      if (agora2.getHours() === 9 && !registroDe(ontemChave())) {
        var titulo = 'Meu Diário de Evolução';
        var opcoes = {
          body: 'Hora de responder o questionário de ontem (' + formatarDataBR(ontemChave()) + ').',
          icon: 'icons/icon-192.png',
          tag: 'lembrete-diario'
        };
        if (navigator.serviceWorker && navigator.serviceWorker.ready) {
          navigator.serviceWorker.ready.then(function (reg) {
            reg.showNotification(titulo, opcoes);
          }).catch(function () { new Notification(titulo, opcoes); });
        } else {
          new Notification(titulo, opcoes);
        }
      }
      agendarLembrete9h();
    }, Math.min(espera, 2147483647));
  }
  $('btn-notificacao').addEventListener('click', function () {
    if (!('Notification' in window)) { atualizarStatusNotificacao(); return; }
    Notification.requestPermission().then(function () {
      atualizarStatusNotificacao();
      agendarLembrete9h();
    });
  });

  /* ---------- Instalação PWA ---------- */
  window.addEventListener('beforeinstallprompt', function (ev) {
    ev.preventDefault();
    promptInstalar = ev;
    $('btn-instalar').hidden = false;
    $('nota-instalar').hidden = true;
  });
  $('btn-instalar').addEventListener('click', function () {
    if (!promptInstalar) return;
    promptInstalar.prompt();
    promptInstalar.userChoice.then(function () {
      promptInstalar = null;
      $('btn-instalar').hidden = true;
    });
  });
  window.addEventListener('appinstalled', function () {
    $('btn-instalar').hidden = true;
    $('nota-instalar').textContent = '✅ Aplicativo instalado. Seus dados continuam salvos neste aparelho.';
    $('nota-instalar').hidden = false;
  });

  /* ---------- Inicialização ---------- */
  function init() {
    montarPerguntas();
    var agora = new Date();
    calAno = agora.getFullYear();
    calMes = agora.getMonth();
    $('graf-mes').value = hojeChave().slice(0, 7);
    $('graf-ano').value = agora.getFullYear();
    abrirFormulario(ontemChave());
    carregarRegistros().then(function () {
      abrirFormulario(ontemChave());
      renderInicio();
    }).catch(function (e) {
      $('status-ontem').textContent = 'Erro ao abrir o armazenamento local: ' +
        (e && e.message ? e.message : e) + '. Verifique se o navegador permite dados de sites.';
    });
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('service-worker.js').catch(function () {
        /* offline indisponível neste contexto; app continua funcionando online */
      });
    }
    agendarLembrete9h();
    document.addEventListener('visibilitychange', function () {
      if (!document.hidden) { agendarLembrete9h(); renderInicio(); }
    });
    window.addEventListener('resize', function () {
      if ($('aba-graficos').classList.contains('ativa')) renderGraficos();
    });
  }
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else init();
})();
}
