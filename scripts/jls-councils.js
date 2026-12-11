(() => {
  const year = document.getElementById('jlsc-year');
  if (year) year.textContent = String(new Date().getFullYear());

  const province = document.getElementById('jlsc-province');
  const district = document.getElementById('jlsc-district');
  const institution = document.getElementById('jlsc-institution');
  const society = document.getElementById('jlsc-society');
  const status = document.getElementById('jlsc-selection-status');
  if (!province || !district || !institution || !society || !status) return;

  const reset = (select, label) => {
    select.innerHTML = `<option value="">${label}</option>`;
    select.disabled = true;
  };
  const enableWithPendingOption = (select, label) => {
    select.innerHTML = `<option value="">${label}</option>`;
    select.disabled = false;
  };

  province.addEventListener('change', () => {
    reset(institution, 'Select a district first');
    reset(society, 'Select an institution first');
    if (!province.value) {
      reset(district, 'Select a province first');
      status.textContent = 'Select a level to view its approved public scope.';
      return;
    }
    enableWithPendingOption(district, 'Approved districts will appear here');
    status.textContent = `${province.value} selected. District and institution records will load from the approved JLSC directory when the data layer is connected.`;
  });

  district.addEventListener('change', () => {
    reset(society, 'Select an institution first');
    if (!district.value) {
      reset(institution, 'Select a district first');
      status.textContent = `${province.value} selected. Choose an approved district to continue.`;
      return;
    }
    enableWithPendingOption(institution, 'Approved law schools will appear here');
    status.textContent = 'District selected. Approved law-school and institution records will be shown after parent-level approval.';
  });

  institution.addEventListener('change', () => {
    if (!institution.value) {
      reset(society, 'Select an institution first');
      status.textContent = 'Choose an approved law school or institution to continue.';
      return;
    }
    enableWithPendingOption(society, 'Approved societies will appear here');
    status.textContent = 'Institution selected. Public law societies and chapters will appear after institution approval.';
  });

  society.addEventListener('change', () => {
    status.textContent = society.value
      ? 'Society selected. Public details are limited to approved, non-sensitive records.'
      : 'Choose an approved society or chapter to continue.';
  });
})();
