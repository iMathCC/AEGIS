import assert from 'node:assert/strict';
import { test } from 'node:test';
import { habitNameCollisions, habitNameKey } from '../lib/habit-collisions.mjs';

test('a chave ignora acento, maiúscula e espaço nas pontas', () => {
  assert.equal(habitNameKey('  Inglês '), 'ingles');
  assert.equal(habitNameKey('MEDITAÇÃO'), 'meditacao');
  assert.notEqual(habitNameKey('Leitura'), habitNameKey('Leituras'));
});

test('lista só os grupos com mais de um hábito, em ordem', () => {
  const habits = [
    { id: '1', name: 'Inglês' },
    { id: '2', name: 'Treino' },
    { id: '3', name: 'ingles' },
    { id: '4', name: 'Água' },
    { id: '5', name: 'agua' },
  ];
  assert.deepEqual(habitNameCollisions(habits), [
    { key: 'agua', habits: [habits[3], habits[4]] },
    { key: 'ingles', habits: [habits[0], habits[2]] },
  ]);
  assert.deepEqual(habitNameCollisions([{ id: '1', name: 'A' }]), []);
});
