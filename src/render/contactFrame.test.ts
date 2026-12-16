import { expect, it } from 'vitest';
import { contactFramePosition } from './contactFrame';
import { v3 } from '../sim/vec3';

it('aligns the cork on a delayed impact frame and blends back to simulation', () => {
  const contact = v3(0.8, 4.2, 3.03);
  const firstSample = v3(0.7, 3.3, 2.8);
  expect(contactFramePosition(firstSample, contact, firstSample, 0)).toEqual(contact);

  const later = v3(0.6, 2.4, 2.6);
  expect(contactFramePosition(later, contact, firstSample, 0.02).y).toBeCloseTo(2.85);
  expect(contactFramePosition(later, contact, firstSample, 0.04)).toEqual(later);
});

it('preserves the path when the first sample already shows contact', () => {
  const contact = v3(0, 0.1, 1.65);
  const later = v3(0, -0.1, 1.64);
  expect(contactFramePosition(later, contact, contact, 0.016)).toEqual(later);
});
