(function () {
  'use strict';

  function copyText(text) {
    if (navigator.clipboard && window.isSecureContext) {
      return navigator.clipboard.writeText(text);
    }
    return new Promise(function (resolve, reject) {
      var field = document.createElement('textarea');
      field.value = text;
      field.setAttribute('readonly', '');
      field.style.position = 'fixed';
      field.style.opacity = '0';
      document.body.appendChild(field);
      field.select();
      try {
        var copied = document.execCommand('copy');
        document.body.removeChild(field);
        copied ? resolve() : reject(new Error('Copy failed'));
      } catch (error) {
        document.body.removeChild(field);
        reject(error);
      }
    });
  }

  var copyButton = document.querySelector('[data-copy-reference]');
  var referenceEl = document.querySelector('[data-reference]');

  if (copyButton && referenceEl) {
    copyButton.addEventListener('click', function () {
      var original = copyButton.textContent;
      copyText(referenceEl.textContent.trim())
        .then(function () {
          copyButton.textContent = 'Copied';
          window.setTimeout(function () {
            copyButton.textContent = original;
          }, 1800);
        })
        .catch(function () {
          copyButton.textContent = 'Press Ctrl+C';
          window.setTimeout(function () {
            copyButton.textContent = original;
          }, 1800);
        });
    });
  }

  document.querySelectorAll('[data-flash-close]').forEach(function (button) {
    button.addEventListener('click', function () {
      var flash = button.closest('[data-flash]');
      if (flash) flash.remove();
    });
  });

  var flashEl = document.querySelector('[data-flash]');
  if (flashEl) {
    window.setTimeout(function () {
      flashEl.remove();
    }, 7000);
  }

  var counterTextarea = document.querySelector('[data-counter-target]');
  if (counterTextarea) {
    var counter = document.getElementById(counterTextarea.getAttribute('data-counter-target'));
    if (counter) {
      var max = Number(counter.getAttribute('data-max')) || 5000;
      var render = function () {
        counter.textContent = counterTextarea.value.length + ' / ' + max;
      };
      counterTextarea.addEventListener('input', render);
      render();
    }
  }

  var urgencySelect = document.querySelector('[data-urgency-select]');
  var urgencyHelp = document.querySelector('[data-urgency-help]');
  if (urgencySelect && urgencyHelp) {
    var updateUrgencyHelp = function () {
      var option = urgencySelect.options[urgencySelect.selectedIndex];
      var text = option ? option.getAttribute('data-description') : '';
      urgencyHelp.textContent = text || 'Choose the option that best matches the situation.';
    };
    urgencySelect.addEventListener('change', updateUrgencyHelp);
    updateUrgencyHelp();
  }

  var categoryRadios = document.querySelectorAll('[data-category-radio]');
  var categoryTitle = document.querySelector('[data-category-title]');
  var categoryHelp = document.querySelector('[data-category-help]');

  if (categoryRadios.length && categoryTitle) {
    var updateCategory = function () {
      var selected = document.querySelector('[data-category-radio]:checked');
      if (!selected) {
        categoryTitle.textContent = 'Choose an emergency type above';
        if (categoryHelp) categoryHelp.textContent = 'Tap a card above to start your report.';
        return;
      }
      categoryTitle.textContent = selected.getAttribute('data-label') || 'Report an emergency';
      if (categoryHelp) {
        categoryHelp.textContent = selected.getAttribute('data-help') || 'Fill in the details below.';
      }
    };

    categoryRadios.forEach(function (radio) {
      radio.addEventListener('change', updateCategory);
    });
    updateCategory();
  }

  var photoInput = document.querySelector('[data-photo-input]');
  var photoDrop = document.querySelector('[data-photo-drop]');

  if (photoInput && photoDrop) {
    var photoPreview = photoDrop.querySelector('[data-photo-preview]');
    var photoText = photoDrop.querySelector('[data-photo-text]');
    var previewUrl = null;

    var resetPhoto = function () {
      if (previewUrl) {
        URL.revokeObjectURL(previewUrl);
        previewUrl = null;
      }
      if (photoPreview) {
        photoPreview.removeAttribute('src');
        photoPreview.hidden = true;
      }
      photoDrop.classList.remove('has-preview');
      if (photoText) photoText.textContent = 'Upload Image';
    };

    photoInput.addEventListener('change', function () {
      var file = photoInput.files && photoInput.files[0];
      if (!file) {
        resetPhoto();
        return;
      }
      if (photoPreview) {
        if (previewUrl) URL.revokeObjectURL(previewUrl);
        previewUrl = URL.createObjectURL(file);
        photoPreview.src = previewUrl;
        photoPreview.hidden = false;
      }
      photoDrop.classList.add('has-preview');
      if (photoText) photoText.textContent = file.name;
    });
  }

  document.querySelectorAll('form[data-confirm]').forEach(function (form) {
    form.addEventListener('submit', function (event) {
      var message = form.getAttribute('data-confirm') || 'Are you sure?';
      if (!window.confirm(message)) {
        event.preventDefault();
      }
    });
  });
})();
