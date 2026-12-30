// @vitest-environment jsdom
import { fireEvent, render, screen } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import { CountInput } from '../src/registration/casino'

it('links the chip field to its hint or error and accepts the same physical counts',()=>{
  const onSubmit=vi.fn()
  render(<CountInput label="Ваш подсчёт" value={null} disabled={false} onSubmit={onSubmit}/>)
  const input=screen.getByRole('spinbutton',{name:'Ваш подсчёт'})
  const button=screen.getByRole('button',{name:'Сохранить подсчёт'})
  const described=()=>document.getElementById(input.getAttribute('aria-describedby')??'')
  expect(described()?.textContent).toBe('0 или сумма, кратная 5')
  fireEvent.change(input,{target:{value:'123'}})
  expect(described()).toBe(screen.getByRole('alert'))
  expect(button).toHaveProperty('disabled',true)
  for(const value of [0,120]){
    fireEvent.change(input,{target:{value:String(value)}})
    expect(screen.queryByRole('alert')).toBeNull()
    fireEvent.click(button)
    expect(onSubmit).toHaveBeenLastCalledWith(value)
  }
  expect(onSubmit).toHaveBeenCalledTimes(2)
})
