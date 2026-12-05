(function () {
  const mainEl = document.getElementById('main');
  const chipsEl = document.getElementById('chips');
  const searchEl = document.getElementById('search');
  const updatedEl = document.getElementById('updated');

  const money = new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' });

  let data = { categories: [] };
  let activeCategory = 'Todas';
  const expandedGroups = new Set();

  function groupKey(catName, groupName) {
    return catName + '::' + groupName;
  }

  function normalize(str) {
    return (str || '')
      .toString()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .toLowerCase();
  }

  function buildHaystack(service, cat, group) {
    const parts = [cat.name, group.name, service.name, service.sub, service.note];
    (service.fields || []).forEach((f) => {
      parts.push(f.label, f.value);
    });
    return normalize(parts.filter(Boolean).join(' '));
  }

  function isYearField(label) {
    return normalize(label) === 'ano';
  }

  // Um valor de "Ano" pode ser um ano único ("2015") ou uma faixa
  // ("2000-2007", "2000 a 2007", "2000/2007"...). Extrai o menor e o maior
  // ano encontrado no texto para saber se um ano digitado cai dentro dele.
  function yearRange(text) {
    const nums = (text || '').match(/\d{4}/g);
    if (!nums || !nums.length) return null;
    const values = nums.map(Number);
    return { min: Math.min(...values), max: Math.max(...values) };
  }

  function yearMatches(token, service) {
    const year = parseInt(token, 10);
    return (service.fields || []).some((f) => {
      if (!isYearField(f.label)) return false;
      const range = yearRange(f.value);
      return range && year >= range.min && year <= range.max;
    });
  }

  // "Inteligente": divide a busca em palavras e exige que TODAS apareçam em
  // algum lugar do item (nome, categoria, subcategoria, observações ou
  // colunas extras), em qualquer ordem — assim "canivete ford ka" ou
  // "ford fusion" encontram o item mesmo se cada palavra estiver em um
  // campo diferente. Um token de 4 dígitos (ex: "2009") também casa se cair
  // dentro de uma faixa de anos do item (ex: coluna Ano = "2006-2012").
  function matchesQuery(service, cat, group, tokens) {
    if (!tokens.length) return true;
    const haystack = buildHaystack(service, cat, group);
    return tokens.every((t) => {
      if (haystack.includes(t)) return true;
      return /^\d{4}$/.test(t) && yearMatches(t, service);
    });
  }

  function renderItem(s) {
    const item = document.createElement('div');
    item.className = 'item';

    const info = document.createElement('div');
    info.className = 'info';

    const otherFields = (s.fields || []).filter((f) => !isYearField(f.label));
    const yearField = (s.fields || []).find((f) => isYearField(f.label));

    const nameRow = document.createElement('div');
    nameRow.className = 'name-row';
    const name = document.createElement('span');
    name.className = 'name';
    name.textContent = s.name;
    nameRow.appendChild(name);
    if (yearField) {
      const year = document.createElement('span');
      year.className = 'year-badge';
      year.textContent = yearField.value;
      nameRow.appendChild(year);
    }
    info.appendChild(nameRow);

    if (s.sub) {
      const sub = document.createElement('div');
      sub.className = 'sub';
      sub.textContent = s.sub;
      info.appendChild(sub);
    }

    if (otherFields.length) {
      const fieldsWrap = document.createElement('div');
      fieldsWrap.className = 'fields';
      otherFields.forEach((f) => {
        const chip = document.createElement('span');
        chip.className = 'field-chip';
        const b = document.createElement('b');
        b.textContent = f.label + ': ';
        chip.appendChild(b);
        chip.appendChild(document.createTextNode(f.value));
        fieldsWrap.appendChild(chip);
      });
      info.appendChild(fieldsWrap);
    }

    if (s.note) {
      const note = document.createElement('div');
      note.className = 'note';
      note.textContent = s.note;
      info.appendChild(note);
    }

    const price = document.createElement('div');
    price.className = 'price';
    price.textContent = typeof s.price === 'number' && s.price > 0 ? money.format(s.price) : (s.price || 'Consultar');

    item.appendChild(info);
    item.appendChild(price);
    return item;
  }

  function render() {
    const tokens = normalize(searchEl.value.trim()).split(/\s+/).filter(Boolean);
    mainEl.innerHTML = '';

    let anyResult = false;

    data.categories.forEach((cat) => {
      if (activeCategory !== 'Todas' && cat.name !== activeCategory) return;

      const groupsOut = [];
      (cat.groups || []).forEach((group) => {
        const matched = (group.services || []).filter((s) => matchesQuery(s, cat, group, tokens));
        if (matched.length) groupsOut.push({ name: group.name, services: matched });
      });
      if (!groupsOut.length) return;
      anyResult = true;

      const section = document.createElement('section');
      section.className = 'category';

      const h2 = document.createElement('h2');
      h2.textContent = cat.name;
      section.appendChild(h2);

      groupsOut.forEach((group) => {
        if (group.name) {
          const key = groupKey(cat.name, group.name);
          const isExpanded = tokens.length > 0 || expandedGroups.has(key);

          const gTitle = document.createElement('div');
          gTitle.className = 'group-title' + (isExpanded ? ' expanded' : '');
          gTitle.title = isExpanded ? 'Toque para recolher' : 'Toque para ver';

          const gName = document.createElement('span');
          gName.textContent = group.name;
          gTitle.appendChild(gName);

          const gCount = document.createElement('span');
          gCount.className = 'group-count';
          gCount.textContent = group.services.length;
          gTitle.appendChild(gCount);

          gTitle.addEventListener('click', () => {
            if (expandedGroups.has(key)) expandedGroups.delete(key);
            else expandedGroups.add(key);
            render();
          });
          section.appendChild(gTitle);

          if (!isExpanded) return;
        }

        const card = document.createElement('div');
        card.className = 'card';
        group.services.forEach((s) => card.appendChild(renderItem(s)));
        section.appendChild(card);
      });

      mainEl.appendChild(section);
    });

    if (!anyResult) {
      const empty = document.createElement('div');
      empty.className = 'empty';
      empty.textContent = 'Nenhum resultado encontrado.';
      mainEl.appendChild(empty);
    }
  }

  function renderChips() {
    chipsEl.innerHTML = '';
    const names = ['Todas', ...data.categories.map((c) => c.name)];
    names.forEach((name) => {
      const chip = document.createElement('div');
      chip.className = 'chip' + (name === activeCategory ? ' active' : '');
      chip.textContent = name;
      chip.addEventListener('click', () => {
        activeCategory = name;
        renderChips();
        render();
      });
      chipsEl.appendChild(chip);
    });
  }

  function formatDate(iso) {
    try {
      const d = new Date(iso);
      if (!iso || isNaN(d.getTime())) return '';
      return 'Atualizado em ' + d.toLocaleDateString('pt-BR') + ' às ' + d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
    } catch (e) {
      return '';
    }
  }

  function mostrar(json, origem) {
    data = json;
    const quando = origem === 'planilha'
      ? 'Direto da planilha · ' + new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })
      : formatDate(json.updatedAt);
    updatedEl.textContent = quando + (origem === 'aparelho' ? ' · sem internet: última tabela salva' : '');
    if (!json.categories.some((c) => c.name === activeCategory)) activeCategory = 'Todas';
    renderChips();
    render();
  }

  // Abre na hora com a última tabela salva no aparelho e, em seguida,
  // troca pela atual (planilha ao vivo, ou o data.json do site).
  const salva = window.TabelaFonte.ultimaSalva();
  if (salva) mostrar(salva.dados, 'aparelho-previa');
  window.TabelaFonte.carregar()
    .then((r) => mostrar(r.dados, r.origem))
    .catch(() => {
      if (!salva) mainEl.innerHTML = '<div class="empty">Não foi possível carregar os dados.</div>';
    });

  searchEl.addEventListener('input', render);

  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('sw.js').catch(() => {});
    });
  }
})();
