const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const { rankHouses, scoreHouse } = require('../lib/assign');

function house(id, occupants, extra = {}) {
  return {
    _id: id,
    name: id,
    gender: extra.gender || ['f', 'female'],
    max_capacity: extra.max_capacity == null ? 4 : extra.max_capacity,
    occupants
  };
}

const girl = (extra = {}) => ({
  age: 16,
  gender: 'f',
  education: 'shs',
  hobbies: [],
  ...extra
});

describe('house ranking', () => {
  it('scores an empty house as a neutral 50', () => {
    const scored = scoreHouse(girl(), { occupants: [] });
    assert.equal(scored.score, 50);
    assert.equal(scored.age, 0.5);
    assert.equal(scored.education, 0.5);
    assert.equal(scored.hobbies, 0.5);
  });

  it('prefers the closer age when education and hobbies match', () => {
    const young = house('young', [{ age: 12, education: 'shs', hobbies: [] }]);
    const old = house('old', [{ age: 30, education: 'shs', hobbies: [] }]);
    const ranked = rankHouses(girl({ age: 13 }), [old, young]);
    assert.equal(ranked[0].house._id, 'young');
    assert.ok(ranked[0].score > ranked[1].score);
  });

  it('prefers the shared education level when ages match', () => {
    const shs = house('shs', [{ age: 16, education: 'shs', hobbies: [] }]);
    const jhs = house('jhs', [{ age: 16, education: 'jhs', hobbies: [] }]);
    const ranked = rankHouses(girl(), [jhs, shs]);
    assert.equal(ranked[0].house._id, 'shs');
    assert.equal(ranked[0].education, 1);
    assert.equal(ranked[1].education, 0);
  });

  it('prefers overlapping hobbies, ignoring case', () => {
    const choir = house('choir', [{ age: 16, education: 'shs', hobbies: ['Choir'] }]);
    const football = house('football', [{ age: 16, education: 'shs', hobbies: ['football'] }]);
    const ranked = rankHouses(girl({ hobbies: ['choir'] }), [football, choir]);
    assert.equal(ranked[0].house._id, 'choir');
    assert.equal(ranked[0].hobbies, 1);
    assert.equal(ranked[1].hobbies, 0);
  });

  it('does not place an attendee in a house of another gender', () => {
    const female = house('female', [{ age: 16, education: 'shs', hobbies: ['choir'] }]);
    const male = house('male', [], { gender: ['m', 'male'] });
    const ranked = rankHouses(girl({ gender: 'male', hobbies: ['choir'] }), [female, male]);
    assert.deepEqual(ranked.map((row) => row.house._id), ['male']);
  });

  it('skips a house that is already at capacity', () => {
    const full = house('full', [{ age: 16, education: 'shs', hobbies: ['choir'] }], { max_capacity: 1 });
    const open = house('open', []);
    const ranked = rankHouses(girl({ hobbies: ['choir'] }), [full, open]);
    assert.deepEqual(ranked.map((row) => row.house._id), ['open']);
  });

  it('breaks a tied score toward the house with fewer occupants, then the smaller id', () => {
    const busier = house('b', [
      { age: 16, education: 'shs', hobbies: ['choir'] },
      { age: 16, education: 'shs', hobbies: ['choir'] }
    ]);
    const quieter = house('a', [{ age: 16, education: 'shs', hobbies: ['choir'] }]);
    const sameSizeLater = house('c', [{ age: 16, education: 'shs', hobbies: ['choir'] }]);
    const ranked = rankHouses(girl({ hobbies: ['choir'] }), [busier, sameSizeLater, quieter]);
    assert.deepEqual(ranked.map((row) => row.house._id), ['a', 'c', 'b']);
  });

  it('prefers an empty house over a house whose occupants are a poor match', () => {
    const far = house('far', [{ age: 40, education: 'lp', hobbies: ['chess'] }]);
    const empty = house('empty', []);
    const ranked = rankHouses(girl({ age: 14, education: 'shs', hobbies: ['choir'] }), [far, empty]);
    assert.equal(ranked[0].house._id, 'empty');
  });
});
