/**
 * Chaveiro Timóteo — bloco "Veículo", comum ao orçamento, serviços e socorros.
 *
 * Monta: Carro/Moto, a PLACA desenhada no padrão Mercosul (é só digitar),
 * e Marca, Modelo e Ano.
 *
 * "Placa inteligente": ao completar uma placa válida, o bloco procura essa
 * placa nos registros que a equipe já fez (orçamentos deste aparelho e
 * serviços/socorros da planilha) e preenche marca, modelo e ano sozinho.
 * Consultar placa em órgão de trânsito (Detran/Senatran) não é aberto ao
 * público: os serviços que fazem isso são pagos, então não usamos.
 *
 * Uso:
 *   var v = Veiculo.montar(elemento, {
 *     valor: { tipo, placa, marca, modelo, ano },
 *     comTipo: true,                       // mostra Carro/Moto
 *     semPlaca: false,                     // true: esconde a placa
 *     buscar: function (placa) { return Promise<{tipo,marca,modelo,ano}|null> },
 *     aoMudar: function (valor) {},
 *   });
 *   v.ler()      -> { tipo, placa, marca, modelo, ano }
 *   v.definir(valor)
 */
(function () {
  'use strict';

  var MARCAS_CARRO = ['Chevrolet', 'Fiat', 'Ford', 'Volkswagen', 'Renault', 'Toyota', 'Honda', 'Hyundai', 'Nissan',
    'Peugeot', 'Citroën', 'Jeep', 'Kia', 'Mitsubishi', 'BYD', 'Caoa Chery', 'BMW', 'Mercedes-Benz', 'Audi', 'Volvo',
    'Land Rover', 'Suzuki', 'Ram', 'JAC', 'GWM', 'Dodge', 'Chrysler', 'Iveco'];
  var MARCAS_MOTO = ['Honda', 'Yamaha', 'Suzuki', 'Kawasaki', 'BMW', 'Dafra', 'Shineray', 'Haojue', 'Triumph',
    'Harley-Davidson', 'Royal Enfield', 'KTM', 'Ducati', 'Kasinski', 'Traxx', 'Bajaj'];

  var contador = 0;

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }

  // Só letras e números, em maiúsculas, no máximo 7.
  function limparPlaca(v) {
    return String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 7);
  }

  // Placa antiga (ABC1234) ou Mercosul (ABC1D23).
  function placaValida(p) {
    return /^[A-Z]{3}[0-9][A-Z0-9][0-9]{2}$/.test(limparPlaca(p));
  }

  // Exibição: antiga com traço (ABC-1234), Mercosul sem (ABC1D23).
  function formatarPlaca(v) {
    var p = limparPlaca(v);
    if (/^[A-Z]{3}[0-9]{4}$/.test(p)) return p.slice(0, 3) + '-' + p.slice(3);
    return p;
  }

  function montar(el, opcoes) {
    opcoes = opcoes || {};
    var id = 'vei' + (++contador);
    var estado = Object.assign({ tipo: 'Carro', placa: '', marca: '', modelo: '', ano: '' }, opcoes.valor || {});
    var ultimaBusca = '';

    el.innerHTML =
      (opcoes.comTipo === false ? '' :
        '<div class="field"><label>Tipo de veículo</label>' +
        '<div class="segmented" data-v="tipo">' +
          '<button type="button" data-value="Carro">Carro</button>' +
          '<button type="button" data-value="Moto">Moto</button>' +
        '</div></div>') +
      '<div class="field"' + (opcoes.semPlaca ? ' hidden' : '') + '><label for="' + id + '-placa">Placa</label>' +
        '<div class="placa-campo">' +
          '<div class="placa">' +
            '<div class="placa-topo"><span class="br">BR</span>BRASIL<span class="bandeira"></span></div>' +
            '<input class="placa-input" id="' + id + '-placa" type="text" inputmode="text" autocomplete="off" autocorrect="off" autocapitalize="characters" spellcheck="false" maxlength="8" placeholder="ABC1D23" aria-label="Placa do veículo">' +
          '</div>' +
          '<div class="placa-info" aria-live="polite">Digite a placa: marca, modelo e ano vêm de registros anteriores.</div>' +
        '</div>' +
      '</div>' +
      '<div class="veiculo-grid">' +
        '<div class="field"><label for="' + id + '-marca">Marca</label><input id="' + id + '-marca" type="text" list="' + id + '-marcas" autocomplete="off" autocapitalize="words" placeholder="Ex.: Fiat"></div>' +
        '<div class="field"><label for="' + id + '-modelo">Modelo</label><input id="' + id + '-modelo" type="text" autocomplete="off" autocapitalize="words" placeholder="Ex.: Uno"></div>' +
        '<div class="field"><label for="' + id + '-ano">Ano</label><input id="' + id + '-ano" type="text" inputmode="numeric" maxlength="9" autocomplete="off" placeholder="2015"></div>' +
      '</div>' +
      '<datalist id="' + id + '-marcas"></datalist>';

    var seg = el.querySelector('[data-v="tipo"]');
    var placaBox = el.querySelector('.placa');
    var inPlaca = el.querySelector('#' + id + '-placa');
    var info = el.querySelector('.placa-info');
    var inMarca = el.querySelector('#' + id + '-marca');
    var inModelo = el.querySelector('#' + id + '-modelo');
    var inAno = el.querySelector('#' + id + '-ano');
    var lista = el.querySelector('#' + id + '-marcas');

    function avisar() {
      if (opcoes.aoMudar) opcoes.aoMudar(ler());
    }

    function pintarTipo() {
      if (seg) Array.prototype.forEach.call(seg.children, function (b) { b.classList.toggle('active', b.dataset.value === estado.tipo); });
      var marcas = estado.tipo === 'Moto' ? MARCAS_MOTO : MARCAS_CARRO;
      lista.innerHTML = marcas.map(function (m) { return '<option value="' + esc(m) + '">'; }).join('');
    }

    function pintar() {
      pintarTipo();
      inPlaca.value = formatarPlaca(estado.placa);
      inMarca.value = estado.marca || '';
      inModelo.value = estado.modelo || '';
      inAno.value = estado.ano || '';
      placaBox.classList.toggle('ok', placaValida(estado.placa));
    }

    function ler() {
      return {
        tipo: estado.tipo || '',
        placa: formatarPlaca(estado.placa),
        marca: (estado.marca || '').trim(),
        modelo: (estado.modelo || '').trim(),
        ano: (estado.ano || '').trim(),
      };
    }

    function definir(v) {
      estado = Object.assign({ tipo: 'Carro', placa: '', marca: '', modelo: '', ano: '' }, v || {});
      ultimaBusca = '';
      info.className = 'placa-info';
      info.textContent = 'Digite a placa: marca, modelo e ano vêm de registros anteriores.';
      pintar();
    }

    function procurar() {
      var p = limparPlaca(estado.placa);
      if (!placaValida(p) || p === ultimaBusca || !opcoes.buscar) return;
      ultimaBusca = p;
      info.className = 'placa-info';
      info.textContent = 'Procurando esta placa nos registros...';
      Promise.resolve().then(function () { return opcoes.buscar(p); }).then(function (r) {
        if (limparPlaca(estado.placa) !== p) return;
        if (!r || !(r.marca || r.modelo || r.ano)) {
          info.textContent = 'Placa nova: preencha marca, modelo e ano.';
          return;
        }
        // Só completa o que ainda está vazio: não apaga o que já foi digitado.
        if (!estado.marca && r.marca) estado.marca = r.marca;
        if (!estado.modelo && r.modelo) estado.modelo = r.modelo;
        if (!estado.ano && r.ano) estado.ano = String(r.ano);
        if (r.tipo === 'Carro' || r.tipo === 'Moto') estado.tipo = r.tipo;
        pintar();
        info.className = 'placa-info achou';
        info.textContent = '✓ Já atendido: ' + [r.marca, r.modelo, r.ano].filter(Boolean).join(' ') + (r.fonte ? ' (' + r.fonte + ')' : '');
        avisar();
      }).catch(function () {
        info.textContent = 'Sem conexão para procurar: preencha marca, modelo e ano.';
      });
    }

    if (seg) seg.addEventListener('click', function (e) {
      var b = e.target.closest('button');
      if (!b) return;
      estado.tipo = b.dataset.value;
      pintarTipo();
      avisar();
    });

    inPlaca.addEventListener('input', function () {
      estado.placa = limparPlaca(inPlaca.value);
      var f = formatarPlaca(estado.placa);
      if (inPlaca.value !== f) inPlaca.value = f;
      var ok = placaValida(estado.placa);
      placaBox.classList.toggle('ok', ok);
      if (ok) procurar();
      else if (estado.placa.length === 7) { info.className = 'placa-info'; info.textContent = 'Confira a placa: ABC1234 ou ABC1D23.'; }
      avisar();
    });
    [[inMarca, 'marca'], [inModelo, 'modelo'], [inAno, 'ano']].forEach(function (par) {
      par[0].addEventListener('input', function () { estado[par[1]] = par[0].value; avisar(); });
    });
    inAno.addEventListener('input', function () {
      var v = inAno.value.replace(/[^0-9\/\-]/g, '');
      if (v !== inAno.value) { inAno.value = v; estado.ano = v; }
    });

    pintar();
    return { ler: ler, definir: definir };
  }

  // Texto curto do veículo: "Carro · Fiat Uno 2015 · Placa ABC1D23".
  function descrever(v, comTipo) {
    if (!v) return '';
    var nome = [v.marca, v.modelo, v.ano].filter(Boolean).join(' ');
    return [comTipo === false ? '' : v.tipo, nome, v.placa ? 'Placa ' + formatarPlaca(v.placa) : ''].filter(Boolean).join(' · ');
  }

  window.Veiculo = {
    montar: montar,
    limparPlaca: limparPlaca,
    placaValida: placaValida,
    formatarPlaca: formatarPlaca,
    descrever: descrever,
  };
})();
