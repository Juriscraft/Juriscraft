(() => {
  const year = document.getElementById('jlsc-year');
  if (year) year.textContent = String(new Date().getFullYear());

  const province = document.getElementById('jlsc-province');
  const division = document.getElementById('jlsc-division');
  const district = document.getElementById('jlsc-district');
  const tehsil = document.getElementById('jlsc-tehsil');
  const institution = document.getElementById('jlsc-institution');
  const society = document.getElementById('jlsc-society');
  const status = document.getElementById('jlsc-selection-status');
  if (!province || !division || !district || !tehsil || !institution || !society || !status) return;

  const directory = {
    Punjab: { division: 'Lahore Division', district: 'Lahore District', tehsil: 'Lahore City Tehsil' },
    Sindh: { division: 'Karachi Division', district: 'Karachi Central District', tehsil: 'Gulberg Town / local unit' },
    'Khyber Pakhtunkhwa': { division: 'Peshawar Division', district: 'Peshawar District', tehsil: 'Peshawar Tehsil' },
    Balochistan: { division: 'Quetta Division', district: 'Quetta District', tehsil: 'Quetta City Tehsil' },
    'Islamabad Capital Territory': { division: 'Islamabad Capital Territory', district: 'Islamabad District', tehsil: 'Islamabad local unit' },
    'Azad Jammu & Kashmir': { division: 'Muzaffarabad Division', district: 'Muzaffarabad District', tehsil: 'Muzaffarabad Tehsil' },
    'Gilgit-Baltistan': { division: 'Gilgit Division', district: 'Gilgit District', tehsil: 'Gilgit Tehsil' }
  };

  const reset = (select, label) => {
    select.innerHTML = `<option value="">${label}</option>`;
    select.disabled = true;
  };
  const setOptions = (select, options, label) => {
    select.innerHTML = `<option value="">${label}</option>${options.map((item) => `<option>${item}</option>`).join('')}`;
    select.disabled = false;
  };
  const selectedScope = () => [province, division, district, tehsil, institution, society].map((item) => item.value).filter(Boolean).join(' / ');

  province.addEventListener('change', () => {
    reset(district, 'Select a division first');
    reset(tehsil, 'Select a district first');
    reset(institution, 'Select a tehsil first');
    reset(society, 'Select an institution first');
    if (!province.value) {
      reset(division, 'Select a province first');
      status.textContent = 'Select a level to view its approved public scope.';
      return;
    }
    const entry = directory[province.value];
    setOptions(division, [entry.division], 'Select division');
    status.textContent = `${province.value} selected. Choose the approved division row to continue through district and tehsil scope.`;
  });

  division.addEventListener('change', () => {
    reset(tehsil, 'Select a district first');
    reset(institution, 'Select a tehsil first');
    reset(society, 'Select an institution first');
    if (!division.value) {
      reset(district, 'Select a division first');
      status.textContent = `${province.value} selected. Choose an approved division to continue.`;
      return;
    }
    const entry = directory[province.value];
    setOptions(district, [entry.district], 'Select district');
    status.textContent = `${division.value} selected. District councils remain scoped to this division.`;
  });

  district.addEventListener('change', () => {
    reset(institution, 'Select a tehsil first');
    reset(society, 'Select an institution first');
    if (!district.value) {
      reset(tehsil, 'Select a district first');
      status.textContent = `${division.value} selected. Choose an approved district to continue.`;
      return;
    }
    const entry = directory[province.value];
    setOptions(tehsil, [entry.tehsil], 'Select tehsil / sub-tehsil');
    status.textContent = `${district.value} selected. Choose the approved tehsil or sub-tehsil row.`;
  });

  tehsil.addEventListener('change', () => {
    reset(society, 'Select an institution first');
    if (!tehsil.value) {
      reset(institution, 'Select a tehsil first');
      status.textContent = `${district.value} selected. Choose an approved tehsil or sub-tehsil to continue.`;
      return;
    }
    setOptions(institution, ['Approved law school / institution record'], 'Select institution');
    status.textContent = `${tehsil.value} selected. Institution records will remain limited to this local scope.`;
  });

  institution.addEventListener('change', () => {
    if (!institution.value) {
      reset(society, 'Select an institution first');
      status.textContent = 'Choose an approved law school or institution to continue.';
      return;
    }
    setOptions(society, ['Approved legal society / chapter record'], 'Select society / chapter');
    status.textContent = 'Institution selected. Public society details are limited to approved, non-sensitive records.';
  });

  society.addEventListener('change', () => {
    status.textContent = society.value
      ? `Approved public scope: ${selectedScope()}. Private member and complaint records remain restricted.`
      : 'Choose an approved society or chapter to continue.';
  });

  const registrationTabs = [...document.querySelectorAll('[data-reg-tab]')];
  const registrationPanels = [...document.querySelectorAll('[data-reg-panel]')];
  registrationTabs.forEach((tab) => tab.addEventListener('click', () => {
    const target = tab.dataset.regTab;
    registrationTabs.forEach((item) => {
      const active = item === tab;
      item.classList.toggle('is-active', active);
      item.setAttribute('aria-selected', String(active));
    });
    registrationPanels.forEach((panel) => { panel.hidden = panel.dataset.regPanel !== target; });
  }));

  document.querySelectorAll('.jlsc-form-card').forEach((form) => form.addEventListener('submit', (event) => {
    event.preventDefault();
    const kind = form.dataset.regPanel === 'organization' ? 'unit' : 'membership';
    const message = form.querySelector('[data-reg-status]');
    if (message) message.textContent = `Your ${kind} application is prepared for the authenticated JLSC workflow. Nothing has been saved yet because council registration storage and approval APIs are not enabled.`;
  }));
})();
