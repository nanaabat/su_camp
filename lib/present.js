function presentAssignment(assignment) {
  if (!assignment || assignment.score == null) return undefined;
  return {
    score: assignment.score,
    age: assignment.age,
    education: assignment.education,
    hobbies: assignment.hobbies
  };
}

function presentOccupant(person) {
  if (!person || typeof person !== 'object' || !person.name) {
    return { _id: person && person._id ? person._id : person };
  }
  return {
    _id: person._id,
    name: person.name,
    age: person.age,
    gender: person.gender,
    education: person.education,
    hobbies: person.hobbies || [],
    sample: Boolean(person.sample)
  };
}

function presentHouse(house, { occupants = true } = {}) {
  const doc = house && house.toObject ? house.toObject() : house;
  const body = {
    _id: doc._id,
    name: doc.name,
    gender: doc.gender,
    max_capacity: doc.max_capacity,
    sample: Boolean(doc.sample)
  };
  if (occupants) {
    body.occupants = (doc.occupants || []).map(presentOccupant);
  }
  return body;
}

function presentHouseSummary(house) {
  if (!house) return null;
  if (!house.name) return house._id || house;
  return presentHouse(house, { occupants: false });
}

function presentAttendee(user) {
  const doc = user && user.toObject ? user.toObject() : user;
  const body = {
    _id: doc._id,
    name: doc.name,
    age: doc.age,
    gender: doc.gender,
    education: doc.education,
    hobbies: doc.hobbies || [],
    sample: Boolean(doc.sample),
    house: presentHouseSummary(doc.house)
  };
  const assignment = presentAssignment(doc.assignment);
  if (assignment) body.assignment = assignment;
  return body;
}

module.exports = {
  presentAttendee,
  presentHouse,
  presentHouseSummary,
  presentOccupant
};
