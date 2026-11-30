'use strict';

/* Motion layer: GSAP + ScrollTrigger + Lenis.
   Everything here is an enhancement. Without these libraries, or with
   reduced motion turned on, the page is complete and still. */

(() => {
  if (!window.gsap || !window.ScrollTrigger) {
    return;
  }

  gsap.registerPlugin(ScrollTrigger);
  document.documentElement.classList.add('has-gsap');

  const q = (selector, root = document) => [...root.querySelectorAll(selector)];
  const ease = 'power2.out'; // n8n.io's ease-out: quick and plain

  const mm = gsap.matchMedia();

  mm.add('(prefers-reduced-motion: no-preference)', () => {

    /* In-page links travel with Lenis. The wheel and touch scroll natively, one to one. */

    let lenis = null;

    if (window.Lenis) {
      lenis = new Lenis({ smoothWheel: false });
      lenis.on('scroll', ScrollTrigger.update);

      // If something else moved the page (find-in-page, a restored position, a script),
      // re-sync Lenis before it handles the next wheel, so it never snaps back.
      const resync = () => {
        if (Math.abs(window.scrollY - lenis.animatedScroll) > 10) {
          lenis.scrollTo(window.scrollY, { immediate: true, force: true });
        }
      };
      window.addEventListener('scroll', resync, { passive: true });
      window.addEventListener('wheel', resync, { capture: true, passive: true });
      window.addEventListener('touchstart', resync, { capture: true, passive: true });
      const raf = time => lenis.raf(time * 1000);
      gsap.ticker.add(raf);
      gsap.ticker.lagSmoothing(0);

      // In-page links: the page travels there, then the arrival cue plays (see arrive in script.js). Longer trips take a little longer.
      q('a[href^="#"]').forEach(link => {
        link.addEventListener('click', event => {
          const id = link.getAttribute('href');
          const element = id === '#top' ? document.querySelector('.hero') : document.querySelector(id);
          if (element === null) {
            return;
          }
          event.preventDefault();
          let to;
          if (id === '#top') {
            to = 0;
          } else {
            // Cards start with their picture, so they land below the menu bar; sections have room above their heading.
            to = element.getBoundingClientRect().top + window.scrollY + (element.closest('.deck') ? -88 : -24);
          }
          to = Math.max(0, Math.min(to, document.documentElement.scrollHeight - window.innerHeight));
          const distance = Math.abs(to - window.scrollY);
          if (distance < 2) {
            window.arrive?.(element);
            return;
          }
          lenis.scrollTo(to, {
            duration: Math.min(1.5, Math.max(0.7, 0.5 + distance / 4000)),
            onComplete: () => window.arrive?.(element)
          });
        });
      });

      // Pause smooth scroll while the photo viewer is open.
      const lightbox = document.querySelector('.lightbox');
      new MutationObserver(() => {
        lightbox.open ? lenis.stop() : lenis.start();
      }).observe(lightbox, { attributes: true, attributeFilter: ['open'] });
    }

    // Anything that moves by itself for more than a few seconds has a pause button.
    const pauseButton = (host, what, onChange) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.className = 'motion-toggle';
      const set = paused => {
        button.textContent = paused ? 'Play' : 'Pause';
        button.setAttribute('aria-label', `${paused ? 'Play' : 'Pause'} ${what}`);
        onChange(paused);
      };
      button.addEventListener('click', () => set(button.textContent === 'Pause'));
      button.textContent = 'Pause';
      button.setAttribute('aria-label', `Pause ${what}`);
      host.append(button);
      return { button, set };
    };

    // If the motion layer arrives late (a slow connection) or the visitor has already moved,
    // the first screen stays as it is instead of replaying its entrance.
    const intro = performance.now() < 3000 && window.scrollY < 80;

    /* Hero canvas, after n8n.io: an endless loop through my workflows (script.js FLOWS.hero). Each request
       is typed and sent; its workflow builds in run order (branches together) with labels typing in; the
       pink run passes through; it rests with "Add steps" by the +; then its labels erase and the next
       one builds. The + adds a chapter at any time, and the loop carries on after it.
       Transforms, opacity and stroke offsets only, so it stays smooth. */
    const flowEvents = new AbortController();
    const heroView = document.querySelector('.flow-view[data-flow="hero"]');
    if (heroView) {
      const view = heroView;
      const camera = view.querySelector('.flow-pan');
      const panTo = x => window.flowPan(view, x);
      const pan = (x, duration = 0.8) => ({ x: () => panTo(x), duration, ease: 'power2.inOut', overwrite: 'auto' });
      const at = el => parseFloat(el.style.left);
      const gap = 0.45; // build: time from one step of the run to the next
      const beat = 0.4; // run: the same, for the pink signal
      let cycle = 0;
      let current = null; // what is playing now, so scrolling away can pause it
      let onScreen = true;
      let paused = false;
      const pause = pauseButton(view.parentElement.querySelector('.flow-actions'), 'the workflow animation', value => {
        paused = value;
        if (current) paused || !onScreen ? current.pause() : current.resume();
      });
      window.flowMotion = true;

      const play = tl => {
        current?.kill();
        current = tl;
        if (!onScreen || paused) tl.pause();
        return tl;
      };
      const parts = () => {
        const stage = view.querySelector('.flow-stage');
        return {
          stage,
          nodes: q('.flow-node', stage),
          links: q('.flow-link', stage),
          end: stage.querySelector('.is-end'),
          hint: stage.querySelector('.flow-hint'),
          hanging: q('.flow-socket, .flow-tool-wire', stage)
        };
      };
      const labelOf = node => node.querySelector('.flow-label, .flow-agent-name');

      // A label typed in, or erased, a letter at a time, as n8n.io's are.
      const typeLabel = (tl, node, show, t) => {
        const label = labelOf(node);
        if (!label) return;
        const text = label.dataset.text ?? (label.dataset.text = label.textContent);
        const count = { n: show ? 0 : text.length };
        if (show) tl.call(() => { label.textContent = ''; }, [], t - 0.01);
        tl.to(count, { n: show ? text.length : 0, duration: 0.35, ease: 'none', onUpdate: () => { label.textContent = text.slice(0, Math.round(count.n)); } }, t);
      };

      const hide = (nodes, links) => {
        gsap.set(nodes, { autoAlpha: 0, scale: 0.85, '--hl': 0 });
        links.forEach(link => {
          gsap.set(link.querySelector('.flow-wire'), { strokeDasharray: 1, strokeDashoffset: 1 });
          gsap.set(link.querySelector('.flow-run'), { strokeDashoffset: 1, opacity: 1 });
          gsap.set(link.querySelectorAll('.flow-port'), { autoAlpha: 0 });
        });
      };

      // Wires draw out of each step and the next steps land on their ends, in run order from `first`.
      // On a narrow screen the camera follows each step as it lands. Returns when the last one lands.
      const addBuild = (tl, nodes, links, start, first) => {
        const rank = el => Number(el.dataset.depth) - first;
        const land = node => Math.max(start, start + (rank(node) - 1) * gap + 0.35);
        const k = parseFloat(getComputedStyle(view).getPropertyValue('--k')) || 1;
        const xs = nodes.map(at);
        const follow = (Math.max(...xs) - Math.min(...xs) + 140) * k > view.clientWidth;
        links.forEach(link => {
          const t = start + rank(link) * gap;
          const [out, into] = link.querySelectorAll('.flow-port');
          tl.to(out, { autoAlpha: 1, duration: 0.2 }, t)
            .to(link.querySelector('.flow-wire'), { strokeDashoffset: 0, duration: gap, ease: 'power2.inOut' }, t);
          if (into) tl.to(into, { autoAlpha: 1, duration: 0.2 }, t + gap - 0.05);
        });
        nodes.forEach(node => {
          tl.to(node, { autoAlpha: 1, scale: 1, duration: 0.5, ease: 'power3.out' }, land(node));
          typeLabel(tl, node, true, land(node) + 0.1);
          if (follow) tl.to(camera, pan(at(node), 0.6), land(node) - 0.15);
        });
        return Math.max(...nodes.map(land)) + 0.5;
      };

      // Each step lights pink in turn and the signal travels each wire. Returns when it has passed.
      const addRun = (tl, nodes, links, start, first) => {
        const rank = el => Number(el.dataset.depth) - first;
        const lit = nodes.filter(node => !node.classList.contains('is-end'));
        lit.forEach(node => tl.to(node, { '--hl': 1, duration: 0.25, ease: 'power2.out' }, start + rank(node) * beat));
        links.forEach(link => tl.to(link.querySelector('.flow-run'), { strokeDashoffset: 0, duration: beat, ease: 'power1.inOut' }, start + rank(link) * beat + 0.1));
        const done = start + Math.max(...lit.map(rank)) * beat + 0.5;
        tl.to(lit, { '--hl': 0, duration: 0.6, ease: 'power2.out' }, done + 1)
          .to(links.map(link => link.querySelector('.flow-run')), { opacity: 0, duration: 0.6 }, done + 1);
        return done + 1.6;
      };

      // Rest: the tag shows by the + for a few seconds, then the canvas erases.
      const addRest = (tl, hint, at0, hasMore) => {
        if (hasMore && hint) {
          tl.to(hint, { autoAlpha: 1, duration: 0.3 }, at0);
        }
        tl.call(erase, [], at0 + (hasMore ? 4.8 : 2.5));
      };

      // Labels erase letter by letter, the steps fade, and the next workflow starts.
      function erase() {
        const { nodes, links, hint, hanging } = parts();
        const tl = gsap.timeline();
        if (hint) tl.to(hint, { autoAlpha: 0, duration: 0.25 }, 0);
        nodes.forEach((node, i) => typeLabel(tl, node, false, i * 0.03));
        tl.to(nodes, { autoAlpha: 0, scale: 0.9, duration: 0.4, stagger: 0.03, ease: 'power2.out' }, 0.3)
          .to([...links, ...hanging], { autoAlpha: 0, duration: 0.4 }, 0.4)
          .call(() => {
            cycle += 1;
            runCycle();
          }, [], '+=0.2');
        play(tl);
      }

      function runCycle(first = false) {
        window.showHeroFlow(view, cycle);
        const { stage, nodes, links, end, hint, hanging } = parts();
        const prompt = stage.querySelector('.flow-prompt');
        const typed = stage.querySelector('.flow-typed');
        const request = typed.textContent;
        const typing = { n: 0 };
        hide(nodes, links);
        gsap.set(hanging, { autoAlpha: 0 });
        gsap.set(hint, { autoAlpha: 0 });
        gsap.set(prompt, { autoAlpha: 0, y: 16, scale: 0.98 });
        typed.textContent = '';
        gsap.set(camera, { x: panTo(600) });

        const tl = gsap.timeline({ delay: first ? (intro ? 1.2 : 0.3) : 0, defaults: { ease: 'power3.out' } });
        // 1. The prompt arrives and the request is typed, then sent.
        tl.to(prompt, { autoAlpha: 1, y: 0, scale: 1, duration: 0.7 })
          .to(typing, { n: request.length, duration: request.length * 0.024, ease: 'none', onUpdate: () => { typed.textContent = request.slice(0, Math.round(typing.n)); } }, '+=0.2')
          .to(stage.querySelector('.flow-send'), { scale: 0.86, duration: 0.12, ease: 'power2.out' }, '+=0.35')
          .to(stage.querySelector('.flow-send'), { scale: 1, duration: 0.4, ease: 'power2.out' })
          .to(prompt, { autoAlpha: 0, y: -12, scale: 0.97, duration: 0.5, ease: 'power2.out' }, '+=0.1');
        // 2. It builds; an agent's tools hang below it once it lands.
        const start = tl.duration() + 0.1;
        tl.to(camera, pan(at(nodes[0])), start - 0.3);
        const built = addBuild(tl, nodes, links, start, 0);
        const agent = stage.querySelector('.is-agent');
        if (agent && hanging.length) {
          tl.to(hanging, { autoAlpha: 1, duration: 0.4, stagger: 0.05 }, start + Number(agent.dataset.depth) * gap + 0.4);
        }
        // 3. The run, 4. the rest.
        const ran = addRun(tl, nodes, links, built + 0.3, 0);
        addRest(tl, hint, ran, !!end);
        play(tl);
      }

      // The + was clicked (script.js has drawn the chapter): show what was mid-build as built, slide on,
      // build the chapter, run it, rest, and carry on looping.
      document.addEventListener('flow:reveal', ({ detail }) => {
        if (detail.view !== view) return;
        if (paused) pause.set(false); // pressing + asks to see the new steps
        current?.kill();
        const { stage, nodes, links, hint, hanging } = parts();
        const added = new Set(detail.added);
        const old = nodes.filter(node => !added.has(node));
        gsap.set(stage.querySelector('.flow-prompt'), { autoAlpha: 0 });
        gsap.set(old, { autoAlpha: 1, scale: 1, '--hl': 0 });
        old.forEach(node => { const label = labelOf(node); if (label?.dataset.text) label.textContent = label.dataset.text; });
        links.filter(link => !added.has(link)).forEach(link => {
          gsap.set(link, { autoAlpha: 1 });
          gsap.set(link.querySelector('.flow-wire'), { strokeDasharray: 1, strokeDashoffset: 0 });
          gsap.set(link.querySelector('.flow-run'), { strokeDashoffset: 1 });
          gsap.set(link.querySelectorAll('.flow-port'), { autoAlpha: 1 });
        });
        gsap.set(hanging, { autoAlpha: 1 });
        gsap.set(hint, { autoAlpha: 0, y: 0 });

        const newNodes = detail.added.filter(el => el.classList.contains('flow-node'));
        const newLinks = detail.added.filter(el => el.classList.contains('flow-link'));
        hide(newNodes, newLinks);
        gsap.set(detail.end, { autoAlpha: 0 });
        const first = Math.min(...newLinks.map(link => Number(link.dataset.depth)));
        const tl = gsap.timeline({ defaults: { ease: 'power3.out' } });
        tl.to(camera, pan(detail.focus, 1), 0);
        const built = addBuild(tl, newNodes, newLinks, 0.45, first);
        if (!detail.done) tl.to(detail.end, { autoAlpha: 1, duration: 0.4 }, built - 0.2);
        const ran = addRun(tl, newNodes, newLinks, built + 0.3, first);
        addRest(tl, hint, ran, !detail.done);
        play(tl);
      }, { signal: flowEvents.signal });

      // Motion turned off: stop the loop and leave the first workflow drawn, still.
      flowEvents.signal.addEventListener('abort', () => {
        current?.kill();
        cycle = 0;
        window.showHeroFlow(view, 0);
        camera.style.transform = '';
      });

      // Only plays while the canvas is on screen.
      ScrollTrigger.create({
        trigger: view,
        start: 'top bottom',
        end: 'bottom top',
        onToggle: self => {
          onScreen = self.isActive;
          if (current) onScreen && !paused ? current.resume() : current.pause();
        }
      });

      // Hide the first draw at once (it would flash fully built), then start the loop.
      hide(q('.flow-node', view), q('.flow-link', view));
      gsap.set(q('.flow-socket, .flow-tool-wire, .flow-hint', view), { autoAlpha: 0 });
      runCycle(true);
    }

    /* Workflow canvas (How I work), after n8n.io: the run lights each step in run order (data-depth,
       so parallel branches move together) and travels each wire. */

    // Lights the steps on show (the later ones are hidden) in run order.
    const flowRun = view => {
      const beat = 0.4;
      const nodes = q('.flow-node:not(.is-later)', view);
      const runs = q('.flow-link:not(.is-later) .flow-run', view);
      const tl = gsap.timeline();
      tl.set(q('.flow-run', view), { strokeDashoffset: 1, opacity: 1 });
      nodes.forEach(node => tl.to(node, { '--hl': 1, duration: 0.25, ease: 'power2.out' }, node.dataset.depth * beat));
      runs.forEach(run => tl.to(run, { strokeDashoffset: 0, duration: beat, ease: 'power1.inOut' }, run.parentNode.dataset.depth * beat + 0.1));
      tl.to(nodes, { '--hl': 0, duration: 0.5, ease: 'power2.out' }, '+=0.9')
        .to(runs, { opacity: 0, duration: 0.5 }, '<');
      return tl;
    };

    /* How I work: the canvas runs once when it comes into view, then again for each step the visitor opens. */

    const methodView = document.querySelector('.flow-view[data-flow="method"]');
    if (methodView) {
      let methodRun = null;
      const runMethod = () => {
        methodRun?.kill();
        methodRun = flowRun(methodView);
      };
      document.addEventListener('method:step', runMethod);
      ScrollTrigger.create({ trigger: methodView, start: 'top 80%', once: true, onEnter: runMethod });
    }

    /* Websites */

    const clients = document.querySelector('.clients');

    /* The browser window scrolls slowly through the whole site while in view.
       Any scroll, touch or key from the visitor hands control to them. */

    const view = document.querySelector('.browser-view');
    if (view) {
      let tour = null;
      let handedOver = false;
      const tourButton = pauseButton(document.querySelector('.browser-bar'), 'the website tour', paused => {
        if (paused) {
          tour?.pause();
        } else {
          handedOver = false;
          tour ? tour.resume() : startTour();
        }
      });
      const stopped = () => tourButton.button.textContent === 'Play';

      const startTour = () => {
        tour?.kill();
        if (handedOver) {
          return;
        }
        const shot = view.querySelector('.site-shot.is-on');
        const run = () => {
          const distance = view.scrollHeight - view.clientHeight;
          if (distance <= 0) {
            return;
          }
          tour = gsap.fromTo(view, { scrollTop: 0 }, {
            scrollTop: distance,
            duration: distance / 70,
            ease: 'none',
            delay: 1.2,
            repeat: -1,
            yoyo: true,
            repeatDelay: 1.5
          });
          if (!ScrollTrigger.isInViewport(view) || stopped()) {
            tour.pause();
          }
        };
        shot && !shot.complete ? shot.addEventListener('load', run, { once: true }) : run();
      };

      const handOver = () => {
        handedOver = true;
        tour?.kill();
        tour = null;
        tourButton.set(true);
      };
      ['wheel', 'touchstart', 'pointerdown', 'keydown'].forEach(type => view.addEventListener(type, handOver, { passive: true }));

      const go = () => {
        if (!stopped()) tour ? tour.resume() : startTour();
      };
      ScrollTrigger.create({
        trigger: view,
        start: 'top bottom',
        end: 'bottom top',
        onEnter: go,
        onEnterBack: go,
        onLeave: () => tour?.pause(),
        onLeaveBack: () => tour?.pause()
      });

      document.addEventListener('site:change', () => {
        tour?.kill();
        tour = null;
        if (ScrollTrigger.isInViewport(view)) {
          startTour();
        }
      });
    }

    // The new site slides in from the side you moved toward: a later tab from the right, an earlier one from the left.
    const siteIndex = () => [...document.querySelectorAll('.site-tab')].findIndex(tab => tab.getAttribute('aria-selected') === 'true');
    let lastSite = siteIndex();
    document.addEventListener('site:change', event => {
      const panel = event.detail;
      const now = siteIndex();
      const dir = now < lastSite ? -1 : 1;
      lastSite = now;
      if (!panel || !ScrollTrigger.isInViewport(clients, 0.1)) {
        return;
      }
      const shot = document.querySelector('.site-shot.is-on');
      gsap.timeline({ defaults: { ease, overwrite: true } })
        .fromTo(shot, { clipPath: dir > 0 ? 'inset(0% 0% 0% 100%)' : 'inset(0% 100% 0% 0%)' }, { clipPath: 'inset(0% 0% 0% 0%)', duration: 0.35, ease: 'power3.out' })
        .fromTo(panel.children, { x: dir * 24, opacity: 0 }, { x: 0, opacity: 1, duration: 0.3, stagger: 0.04 }, '<');
    });

    // The name is refit once the font is in, then every trigger is measured again.
    const refit = () => {
      window.fitDisplayType?.();
      ScrollTrigger.refresh();
    };
    document.fonts?.ready.then(refit);
    // This layer loads after the first paint, so the page may have finished loading already.
    if (document.readyState === 'complete') {
      ScrollTrigger.refresh();
    } else {
      window.addEventListener('load', () => ScrollTrigger.refresh());
    }

    // Opening a dropdown makes the page taller; move the later triggers with it.
    let refreshTimer;
    const onToggle = () => {
      clearTimeout(refreshTimer);
      refreshTimer = setTimeout(() => ScrollTrigger.refresh(), 120);
    };
    document.addEventListener('toggle', onToggle, true);
    // An expand region slides open over .3s; measure once it has finished.
    const onExpand = () => {
      clearTimeout(refreshTimer);
      refreshTimer = setTimeout(() => ScrollTrigger.refresh(), 350);
    };
    document.addEventListener('expand:change', onExpand);

    return () => {
      lenis?.destroy();
      document.removeEventListener('toggle', onToggle, true);
      document.removeEventListener('expand:change', onExpand);
      q('.motion-toggle').forEach(button => button.remove());
      flowEvents.abort();
      window.flowMotion = false;
    };
  });
})();
