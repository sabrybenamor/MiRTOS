/* ---- board.c: core bring-up, the 1 kHz time base and the LED --------------
 * Ported from the fault-analyzer's src/system_init.c.
 */
#include <stdint.h>

#include "core_armv7m.h"
#include "board.h"

#define LED_TOGGLE_MS       (500U)

static volatile uint32_t tick_count;


void board_init(void)
{
    system_init();                                           // faults on, div-by-zero trap on, write buffer off
    led_init();                                              // PA5 output
    uart_init();                                             // LPUART1 console on PA2/PA3 (ST-LINK VCP)
}


void system_init(void)
{
    // Enable fault exceptions
    SCB_SHCSR |= (MEMFAULTENA | BUSFAULTENA | USGFAULTENA);

    // Enable divide-by-zero trap
    CCR |= CCR_DIV_0_TRP;

    // Enable write buffer disable on Cortex-M4
    SCB_ACTLR |= DISDEFWBUF;
}


void system_reset(void)
{
    DSB();

    SCB_AIRCR = AIRCR_VECTKEY | (SCB_AIRCR & AIRCR_PRIGROUP_MSK) | AIRCR_SYSRESETREQ;

    DSB();                                                   // make sure the request itself has reached the core

    while (1) { }                                            // the reset takes a few cycles to land; do not run on
}


void led_init(void)
{
    // Enable GPIOA clock
    RCC_AHB2EN_R |= GPIOAEN;                                 // clock the GPIOA port

    // PA5 as general purpose output (LED) - MODER[11:10] = 01
    GPIOA_MODE_R |=  (1U<<10);                               // set MODER bit 10
    GPIOA_MODE_R &= ~(1U<<11);                               // clear MODER bit 11
}


void led_toggle(void)
{
    GPIOA_OD_R ^= LED_PIN;                                   // toggle the PA5 output bit
}


/* Sprint 3 hands this vector to the kernel (tick counter + wake list) and the
 * blink moves into a thread. Until then it is the board's own heartbeat. */
void SysTick_Handler(void)
{
    tick_count++;                                            // one more millisecond has elapsed

    if ((tick_count % LED_TOGGLE_MS) == 0U) {                // reached the next blink boundary?
        led_toggle();                                        // toggle every 500 ticks = 500 ms
    }
}


uint32_t millis(void)
{
    return tick_count;                                       // 32-bit aligned read is atomic on Cortex-M4
}


void delay_ms(uint32_t ms)
{
    uint32_t start = tick_count;                             // remember the tick we started at
    while ((tick_count - start) < ms) { }                    // unsigned subtraction stays correct across rollover
}


void sys_tick_init(void)
{
    uint32_t reload = (SYSCLK_HZ / TICK_RATE_HZ) - 1U;       // core clocks per tick, minus one

    if (reload > STK_LOAD_MAX) {                             // period too long for the 24-bit field?
        return;                                              // requested period does not fit the 24-bit reload
    }

    STK_CTRL = 0;                                            // stop the counter before reprogramming
    STK_LOAD = reload;                                       // period = (reload + 1) core clocks
    STK_VAL  = 0;                                            // clear counter and COUNTFLAG

    /* Lowest priority so faults and IRQs preempt the tick. The shift comes from
     * the board's implemented priority bits, never a literal. */
    SCB_SHPR3 = (SCB_SHPR3 & ~(0xFFU << 24))
              | ((0xFFU & ~((1U << (8U - PORT_NVIC_PRIO_BITS)) - 1U)) << 24);

    tick_count = 0;                                          // start the time base from zero
    STK_CTRL = STK_CTRL_CLKSOURCE | STK_CTRL_TICKINT | STK_CTRL_ENABLE; // processor clock, interrupt on, counter running
}


/* newlib's __libc_init_array calls _init before running the static
 * constructors; nothing to do here, but the symbol must exist. */
void _init(void) { }
