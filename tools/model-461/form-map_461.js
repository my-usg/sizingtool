/**
 * How to drive this tool's form, for the browser test.
 *
 * The shared harness (build/browser_test.js) knows how to load a block and read
 * its output, but not which control corresponds to which input - that is
 * specific to each tool's form. This file supplies that mapping.
 *
 * `d` provides: d.set(id, value) for number/select controls (ids are without
 * the "usg-" prefix) and d.radio(name, value) for radio groups.
 */

module.exports = {
  fill(d, input) {
    if (input.inlet !== undefined) d.set('inlet', input.inlet);
    if (input.outlet !== undefined) d.set('outlet', input.outlet);
    if (input.flow !== undefined) d.set('flow', input.flow);
    if (input.min_flow !== undefined) d.set('minflow', input.min_flow);
    if (input.maop !== undefined) d.set('maop', input.maop);

    if (input.inlet_units) d.set('inlet-units', input.inlet_units);
    if (input.outlet_units) d.set('outlet-units', input.outlet_units);
    if (input.flow_units) d.set('flow-units', input.flow_units);
    if (input.maop_units) d.set('maop-units', input.maop_units);


    // Monitor protection only - a plain Yes/No, with no preference or IRV psi.
    if (input.opp_required) d.radio('opp', 'Yes');

    // Standard / V-Port orifice preference. The input carries the algorithm's
    // value ("vport"), while the control shows the label ("V-Port").
    if (input.vp_preference === 'vport') d.radio('vp', 'V-Port');

    if (input.high_efficiency) {
      d.radio('higheff', 'Yes');
      if (input.high_efficiency_pct !== undefined) d.set('pload', input.high_efficiency_pct);
    }
    if (input.override_oversize) {
      d.radio('override', 'Yes');
      if (input.oversize_pct !== undefined) d.set('oversize', input.oversize_pct);
    }

    if (input.gas_type) d.set('gastype', input.gas_type);
    if (input.specific_gravity !== undefined) d.set('sg', input.specific_gravity);

    if (input.high_altitude) {
      d.radio('elevation', 'Yes');
      if (input.atmospheric_pressure !== undefined) d.set('patm', input.atmospheric_pressure);
    }
  },

  // Extra checks specific to this tool's form, run once.
  formChecks(d, check) {
    const doc = d.doc;
    check('required labels start red', doc.getElementById('usg-label-inlet').classList.contains('usg-req'));
    d.set('inlet', 10);
    check('label clears when filled', !doc.getElementById('usg-label-inlet').classList.contains('usg-req'));

    check('min-flow field present (this tool has one)', doc.getElementById('usg-minflow') !== null);
    check('no IRV/monitor preference radio (monitor only)',
      doc.querySelector('input[name="usg-opppref"]') === null);
    check('no partial-IRV question', doc.querySelector('input[name="usg-partial"]') === null);
    check('protection is a plain Yes/No',
      doc.querySelectorAll('input[name="usg-opp"]').length === 2);
    check('orifice preference offers Standard and V-Port',
      Array.from(doc.querySelectorAll('input[name="usg-vp"]')).map(i => i.value)
        .join(',') === 'Standard,V-Port');
    check('orifice preference defaults to Standard',
      doc.querySelector('input[name="usg-vp"][value="Standard"]').checked);
    d.radio('opp', 'Yes');

    d.radio('higheff', 'Yes');
    check('% load slider appears', doc.getElementById('usg-pload-block').style.display === '');
    d.set('pload', 60);
    check('slider badge updates', doc.getElementById('usg-pload-val').textContent === '60');

    d.radio('override', 'Yes');
    check('oversize slider appears', doc.getElementById('usg-oversize-block').style.display === '');

    d.set('gastype', 'Other');
    check('specific gravity appears', doc.getElementById('usg-sg-block').style.display === '');

    d.radio('elevation', 'Yes');
    check('atmospheric pressure appears', doc.getElementById('usg-patm-block').style.display === '');

    check('no combustion-regulator question', doc.querySelector('input[name="usg-combust"]') === null);

    check('no pipe-size field (not on this tool)', doc.getElementById('usg-pipesize') === null);

    check('no +/- steppers', doc.querySelectorAll('.usg-step').length === 0);
    check('no info tooltips (their text is in the Details)', doc.querySelectorAll('.usg-help').length === 0,
      doc.querySelectorAll('.usg-help').length);
  }
};
