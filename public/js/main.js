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

  document.querySelectorAll('[data-copy-text]').forEach(function (button) {
    button.addEventListener('click', function () {
      var original = button.textContent;
      copyText(button.getAttribute('data-copy-text') || '')
        .then(function () {
          button.textContent = 'Copied';
          window.setTimeout(function () {
            button.textContent = original;
          }, 1800);
        })
        .catch(function () {
          button.textContent = 'Select and copy';
        });
    });
  });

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

  document.querySelectorAll('[data-location-capture]').forEach(function (wrapper) {
    var button = wrapper.querySelector('[data-locate]');
    var status = wrapper.querySelector('[data-locate-status]');
    var latitudeInput = wrapper.querySelector('[data-coordinate-latitude]');
    var longitudeInput = wrapper.querySelector('[data-coordinate-longitude]');

    if (!button || !latitudeInput || !longitudeInput) return;

    button.addEventListener('click', function () {
      if (!window.isSecureContext && window.location.hostname !== 'localhost') {
        if (status) status.textContent = 'Location sharing needs a secure HTTPS connection. Describe the landmark instead.';
        return;
      }

      if (!navigator.geolocation) {
        if (status) status.textContent = 'This browser cannot share a location.';
        return;
      }

      var original = button.textContent;
      button.disabled = true;
      button.textContent = 'Getting location...';
      if (status) status.textContent = 'Allow location access to help responders find you.';

      navigator.geolocation.getCurrentPosition(
        function (position) {
          latitudeInput.value = position.coords.latitude.toFixed(6);
          longitudeInput.value = position.coords.longitude.toFixed(6);
          if (status) {
            status.textContent = 'Location captured (accurate to about '
              + Math.round(position.coords.accuracy) + ' m).';
          }
          button.disabled = false;
          button.textContent = 'Update my location';
        },
        function (error) {
          var messages = {
            1: 'Location permission was denied. You can still describe the landmark.',
            2: 'Your location could not be determined. Try again outside or near a window.',
            3: 'Getting your location timed out. Try again.'
          };
          if (status) status.textContent = messages[error.code] || 'Location could not be captured.';
          button.disabled = false;
          button.textContent = original;
        },
        { enableHighAccuracy: true, timeout: 12000, maximumAge: 60000 }
      );
    });
  });

  var liveBoard = document.querySelector('[data-live-board]');
  if (liveBoard) {
    var liveSeconds = Math.max(5, Number(liveBoard.getAttribute('data-live-seconds')) || 15);
    var liveTimer = null;
    var liveStats = liveBoard.querySelector('.stat-grid');
    var liveDispatches = liveBoard.querySelector('.dispatch-board');

    var scheduleLiveRefresh = function () {
      window.clearTimeout(liveTimer);
      if (!document.contains(liveBoard)) return;
      liveTimer = window.setTimeout(refreshLiveBoard, liveSeconds * 1000);
    };

    var refreshLiveBoard = function () {
      if (document.hidden) {
        scheduleLiveRefresh();
        return;
      }

      fetch(window.location.href, {
        credentials: 'same-origin',
        cache: 'no-store',
        headers: { 'X-Requested-With': 'live-board' }
      })
        .then(function (response) {
          if (!response.ok) throw new Error('Live refresh failed');
          return response.text();
        })
        .then(function (html) {
          var parsed = new DOMParser().parseFromString(html, 'text/html');
          var nextStats = parsed.querySelector('.stat-grid');
          var nextDispatches = parsed.querySelector('.dispatch-board');

          if (nextStats && liveStats) {
            liveStats.replaceWith(nextStats);
            liveStats = nextStats;
          }
          if (nextDispatches && liveDispatches) {
            liveDispatches.replaceWith(nextDispatches);
            liveDispatches = nextDispatches;
          }
        })
        .catch(function () {
          /* Keep the current board if the refresh fails. */
        })
        .finally(scheduleLiveRefresh);
    };

    document.addEventListener('visibilitychange', function () {
      if (!document.hidden) refreshLiveBoard();
    });

    scheduleLiveRefresh();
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
