(function (global) {
  'use strict';

  var TV = global.TV = global.TV || {};

  var stack = [];
  var onChangeCallbacks = [];

  function notify() {
    var top = current();
    for (var i = 0; i < onChangeCallbacks.length; i++) {
      onChangeCallbacks[i](top, stack);
    }
  }

  function current() {
    return stack.length > 0 ? stack[stack.length - 1] : null;
  }

  function replaceTab(tabId) {
    stack = [{ type: 'tab', tab: tabId, savedFocus: null }];
    notify();
  }

  function push(route, savedFocus) {
    if (stack.length > 0 && savedFocus) {
      stack[stack.length - 1].savedFocus = savedFocus;
    }
    stack.push(route);
    notify();
  }

  function pop() {
    if (stack.length <= 1) return null;
    var popped = stack.pop();
    notify();
    return popped;
  }

  function onChange(fn) {
    onChangeCallbacks.push(fn);
  }

  function getStack() {
    return stack;
  }

  TV.router = {
    current: current,
    replaceTab: replaceTab,
    push: push,
    pop: pop,
    onChange: onChange,
    getStack: getStack,
  };
})(window);
