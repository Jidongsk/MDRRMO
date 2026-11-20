const {
  BARANGAY_VALUES,
  CATEGORY_VALUES,
  URGENCY_VALUES,
  UNIT_KIND_VALUES,
  UNIT_STATUS_VALUES,
  DISPATCH_OUTCOME_VALUES,
  ACCOUNT_ROLE_VALUES,
  RESPONDER_AGENCY_VALUES,
} = require('./constants');

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const PHONE_PATTERN = /^[0-9+()\-.\s]+$/;
const USERNAME_PATTERN = /^[A-Za-z0-9._-]{3,40}$/;

function parseCoordinates(latitudeInput, longitudeInput, errors) {
  const latitudeText = String(latitudeInput || '').trim();
  const longitudeText = String(longitudeInput || '').trim();

  if (!latitudeText && !longitudeText) {
    return { latitude: null, longitude: null };
  }

  if (!latitudeText || !longitudeText) {
    errors.coordinates = 'Share your current location again so both coordinates are captured.';
    return { latitude: null, longitude: null };
  }

  const latitude = Number(latitudeText);
  const longitude = Number(longitudeText);

  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)
    || latitude < -90 || latitude > 90 || longitude < -180 || longitude > 180) {
    errors.coordinates = 'The shared location is invalid. Share your current location again.';
    return { latitude: null, longitude: null };
  }

  return { latitude, longitude };
}

function validateReport(input = {}) {
  const values = {
    name: String(input.name || '').trim(),
    phone: String(input.phone || '').trim(),
    email: String(input.email || '').trim(),
    barangay: String(input.barangay || '').trim(),
    location: String(input.location || '').trim(),
    latitude: String(input.latitude || '').trim(),
    longitude: String(input.longitude || '').trim(),
    category: String(input.category || '').trim(),
    urgency: String(input.urgency || 'medium').trim(),
    people_affected: String(input.people_affected || '').trim(),
    subject: String(input.subject || '').trim(),
    message: String(input.message || '').trim(),
  };

  const errors = {};

  if (values.name && values.name.length < 2) {
    errors.name = 'Name must be at least 2 characters, or leave it blank.';
  } else if (values.name.length > 80) {
    errors.name = 'Name must be 80 characters or fewer.';
  }

  if (values.phone) {
    if (!PHONE_PATTERN.test(values.phone) || values.phone.length > 20) {
      errors.phone = 'Use only numbers, spaces, +, -, or parentheses.';
    } else {
      const digits = values.phone.replace(/\D/g, '');
      if (digits.length < 7 || digits.length > 15) {
        errors.phone = 'Enter a valid contact number (7-15 digits).';
      }
    }
  }

  if (values.email.length > 254) {
    errors.email = 'Email must be 254 characters or fewer.';
  } else if (values.email && !EMAIL_PATTERN.test(values.email)) {
    errors.email = 'Enter a valid email address, or leave it blank.';
  }

  if (!BARANGAY_VALUES.includes(values.barangay)) {
    errors.barangay = 'Choose the barangay where help is needed.';
  }

  if (!values.location) {
    errors.location = 'Enter the incident location so responders can find it.';
  } else if (values.location.length > 200) {
    errors.location = 'Purok, street, or landmark must be 200 characters or fewer.';
  }

  const coordinates = parseCoordinates(values.latitude, values.longitude, errors);

  if (!CATEGORY_VALUES.includes(values.category)) {
    errors.category = 'Choose the type of emergency or need.';
  }

  if (!URGENCY_VALUES.includes(values.urgency)) {
    errors.urgency = 'Choose how urgent the situation is.';
  }

  if (values.people_affected) {
    if (!/^\d+$/.test(values.people_affected)) {
      errors.people_affected = 'Enter the number of people as a whole number.';
    } else {
      const people = Number(values.people_affected);
      if (people < 1 || people > 100000) {
        errors.people_affected = 'Enter a number between 1 and 100,000.';
      }
    }
  }

  if (values.subject) {
    if (values.subject.length < 5) {
      errors.subject = 'Describe the situation in at least 5 characters.';
    } else if (values.subject.length > 120) {
      errors.subject = 'Summary must be 120 characters or fewer.';
    }
  }

  if (values.message.length < 10) {
    errors.message = 'Give a few more details so responders can prepare.';
  } else if (values.message.length > 5000) {
    errors.message = 'Details must be 5,000 characters or fewer.';
  }

  return {
    errors,
    values,
    coordinates,
    isValid: Object.keys(errors).length === 0,
  };
}

function validatePasswordChange(input = {}) {
  const currentPassword = String(input.currentPassword || '');
  const newPassword = String(input.newPassword || '');
  const confirmPassword = String(input.confirmPassword || '');
  const errors = {};

  if (!currentPassword) {
    errors.currentPassword = 'Enter your current password.';
  }

  if (newPassword.length < 10) {
    errors.newPassword = 'New password must be at least 10 characters.';
  } else if (newPassword.length > 200) {
    errors.newPassword = 'New password must be 200 characters or fewer.';
  } else if (newPassword === currentPassword) {
    errors.newPassword = 'New password must be different from the current password.';
  }

  if (newPassword !== confirmPassword) {
    errors.confirmPassword = 'Passwords do not match.';
  }

  return { errors, currentPassword, newPassword, isValid: Object.keys(errors).length === 0 };
}

function validateUnit(input = {}) {
  const values = {
    name: String(input.name || '').trim(),
    kind: String(input.kind || '').trim(),
    agency: String(input.agency || '').trim(),
    contact: String(input.contact || '').trim(),
    status: String(input.status || 'available').trim(),
    notes: String(input.notes || '').trim(),
  };

  const errors = {};

  if (values.name.length < 2) {
    errors.name = 'Enter a unit name.';
  } else if (values.name.length > 60) {
    errors.name = 'Unit name must be 60 characters or fewer.';
  }

  if (!UNIT_KIND_VALUES.includes(values.kind)) {
    errors.kind = 'Choose a valid unit type.';
  }

  if (values.agency && !RESPONDER_AGENCY_VALUES.includes(values.agency)) {
    errors.agency = 'Choose a valid responding agency.';
  }

  if (values.contact.length > 40) {
    errors.contact = 'Contact must be 40 characters or fewer.';
  }

  if (!UNIT_STATUS_VALUES.includes(values.status)) {
    errors.status = 'Choose a valid unit status.';
  }

  if (values.notes.length > 500) {
    errors.notes = 'Notes must be 500 characters or fewer.';
  }

  return { errors, values, isValid: Object.keys(errors).length === 0 };
}

function validateDispatch(input = {}) {
  const values = {
    unit_id: String(input.unit_id || '').trim(),
    eta_minutes: String(input.eta_minutes || '').trim(),
    notes: String(input.notes || '').trim(),
  };

  const errors = {};
  const unitId = Number.parseInt(values.unit_id, 10);

  if (!Number.isInteger(unitId) || unitId <= 0) {
    errors.unit_id = 'Choose a response unit.';
  }

  if (!/^\d+$/.test(values.eta_minutes)) {
    errors.eta_minutes = 'Enter the ETA in whole minutes.';
  } else {
    const minutes = Number(values.eta_minutes);
    if (minutes < 1 || minutes > 1440) {
      errors.eta_minutes = 'ETA must be between 1 and 1,440 minutes.';
    }
  }

  if (values.notes.length > 500) {
    errors.notes = 'Dispatch notes must be 500 characters or fewer.';
  }

  return {
    errors,
    values,
    unitId: Number.isInteger(unitId) && unitId > 0 ? unitId : null,
    etaMinutes: /^\d+$/.test(values.eta_minutes) ? Number(values.eta_minutes) : null,
    isValid: Object.keys(errors).length === 0,
  };
}

function validateResponderAccept(input = {}) {
  const responderName = String(input.responder_name || '').trim();
  const errors = {};

  if (responderName.length < 2) {
    errors.responder_name = 'Enter your name so the dispatcher knows who accepted.';
  } else if (responderName.length > 80) {
    errors.responder_name = 'Name must be 80 characters or fewer.';
  }

  return { errors, responderName, isValid: Object.keys(errors).length === 0 };
}

function validateResponderDecline(input = {}) {
  const reason = String(input.reason || '').trim();
  const errors = {};

  if (reason.length < 3) {
    errors.reason = 'Give a short reason for declining this dispatch.';
  } else if (reason.length > 500) {
    errors.reason = 'Reason must be 500 characters or fewer.';
  }

  return { errors, reason, isValid: Object.keys(errors).length === 0 };
}

function validateResponderOutcome(input = {}) {
  const outcome = String(input.outcome || '').trim();
  const notes = String(input.outcome_notes || '').trim();
  const errors = {};

  if (!DISPATCH_OUTCOME_VALUES.includes(outcome)) {
    errors.outcome = 'Choose what happened during the response.';
  }

  if (notes.length > 1000) {
    errors.outcome_notes = 'Outcome notes must be 1,000 characters or fewer.';
  } else if (outcome === 'other' && notes.length < 5) {
    errors.outcome_notes = 'Describe the other outcome in at least 5 characters.';
  }

  return { errors, outcome, notes, isValid: Object.keys(errors).length === 0 };
}

function validateNewUser(input = {}) {
  const values = {
    username: String(input.username || '').trim(),
    password: String(input.password || ''),
    role: String(input.role || '').trim(),
    agency: String(input.agency || '').trim(),
  };
  const errors = {};

  if (!USERNAME_PATTERN.test(values.username)) {
    errors.username = 'Use 3-40 letters, numbers, dots, underscores, or hyphens.';
  }

  if (values.password.length < 10) {
    errors.password = 'Password must be at least 10 characters.';
  } else if (values.password.length > 200) {
    errors.password = 'Password must be 200 characters or fewer.';
  }

  if (!ACCOUNT_ROLE_VALUES.includes(values.role)) {
    errors.role = 'Choose a valid account role.';
  } else if (values.role === 'responder') {
    if (!RESPONDER_AGENCY_VALUES.includes(values.agency)) {
      errors.agency = 'Choose the responder agency.';
    }
  } else {
    values.agency = '';
  }

  return { errors, values, isValid: Object.keys(errors).length === 0 };
}

function validateAccountPassword(input = {}) {
  const password = String(input.password || '');
  const errors = {};

  if (password.length < 10) {
    errors.password = 'Password must be at least 10 characters.';
  } else if (password.length > 200) {
    errors.password = 'Password must be 200 characters or fewer.';
  }

  return { errors, password, isValid: Object.keys(errors).length === 0 };
}

module.exports = {
  validateReport,
  validatePasswordChange,
  validateUnit,
  validateDispatch,
  validateResponderAccept,
  validateResponderDecline,
  validateResponderOutcome,
  validateNewUser,
  validateAccountPassword,
};
