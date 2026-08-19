/* ---- board.h: NUCLEO-G474RE board package -------------------------------
 *
 * Ported from the fault-analyzer's cmsis/stm32g474.h + system_init.h. This is
 * an SoC header: it may only be included from board/, port/ and apps/, NEVER
 * from kernel/ (CI greps for it).
 *
 * Core/architecture registers (SCB, SysTick, MPU, DSB/ISB) live in
 * port/armv7em/core_armv7m.h. Only SoC registers belong here.
 */
#ifndef BOARD_G474_H
#define BOARD_G474_H

#include <stdint.h>

#include "uart.h"                                                                       // console + print helpers, so apps need only board.h

#define BOARD_NAME          "NUCLEO-G474RE (Cortex-M4 @ HSI16)"

/* The board's implemented NVIC priority bits. 4 on this part; NOT universal
 * (other vendors implement 3). Every priority shift in port/ derives from this
 * -- a literal '<< 4' anywhere is a review failure. */
#define PORT_NVIC_PRIO_BITS (4U)


#define PERIPH_BASE         (0x40000000UL)                                              // start of the peripheral region
#define APB1PERIPH_OFFSET   (0x00000000UL)                                              // APB1 bus offset from PERIPH_BASE
#define AHB1PERIPH_OFFSET   (0x00020000UL)                                              // AHB1 bus offset from PERIPH_BASE
#define AHB2PERIPH_OFFSET   (0x08000000UL)                                              // AHB2 bus offset from PERIPH_BASE
#define APB1PERIPH_BASE     (PERIPH_BASE + APB1PERIPH_OFFSET)                           // APB1 bus base address
#define AHB1PERIPH_BASE     (PERIPH_BASE + AHB1PERIPH_OFFSET)                           // AHB1 bus base address
#define AHB2PERIPH_BASE     (PERIPH_BASE + AHB2PERIPH_OFFSET)                           // AHB2 bus base address


#define RCC_OFFSET          (0x1000UL)                                                  // RCC offset inside the AHB1 bus
#define RCC_BASE            (AHB1PERIPH_BASE + RCC_OFFSET)                              // RCC block base address
#define AHB2EN_R_OFFSET     (0x4CUL)                                                    // AHB2ENR offset inside RCC
#define APB1EN_R_OFFSET     (0x5CUL)                                                    // APB1ENR1 offset inside RCC
#define RCC_AHB2EN_R        (*(volatile unsigned int *)(RCC_BASE + AHB2EN_R_OFFSET))    // AHB2 clock enable register
#define RCC_APB1EN_R        (*(volatile unsigned int *)(RCC_BASE + APB1EN_R_OFFSET))    // APB1 clock enable register
#define GPIOAEN             (1U<<0)                                                     // AHB2ENR bit 0: GPIOA clock enable
#define LPUART1EN           (1U<<0)                                                     // APB1ENR2 bit 0: LPUART1 clock enable


#define CSR_R_OFFSET        (0x94UL)                                                    // CSR offset inside RCC
#define RCC_CSR_R           (*(volatile unsigned int *)(RCC_BASE + CSR_R_OFFSET))       // control/status register
#define RCC_CSR_RMVF        (1U<<23)                                                    // CSR bit 23 (NOT 24 -- bit 24 is reserved on G4): write 1 to clear every reset flag below
#define RCC_CSR_OBLRSTF     (1U<<25)                                                    // CSR bit 25: option byte loader reset
#define RCC_CSR_PINRSTF     (1U<<26)                                                    // CSR bit 26: NRST pin reset
#define RCC_CSR_BORRSTF     (1U<<27)                                                    // CSR bit 27: brown-out reset, i.e. a real power cycle
#define RCC_CSR_SFTRSTF     (1U<<28)                                                    // CSR bit 28: software reset via AIRCR.SYSRESETREQ
#define RCC_CSR_IWDGRSTF    (1U<<29)                                                    // CSR bit 29: independent watchdog reset
#define RCC_CSR_WWDGRSTF    (1U<<30)                                                    // CSR bit 30: window watchdog reset
#define RCC_CSR_LPWRRSTF    (1U<<31)                                                    // CSR bit 31: illegal low-power mode entry reset
#define RCC_CSR_RSTF_MSK    (0xFEU<<24)                                                 // all seven reset flags, CSR bits 31:25


#define GPIOA_OFFSET        (0x0000UL)                                                  // GPIOA offset inside the AHB2 bus
#define GPIOA_BASE          (AHB2PERIPH_BASE + GPIOA_OFFSET)                            // GPIOA block base address
#define MODE_R_OFFSET       (0x00UL)                                                    // MODER offset inside a GPIO block
#define OD_R_OFFSET         (0x14UL)                                                    // ODR offset inside a GPIO block
#define AFRL_R_OFFSET       (0x20UL)                                                    // AFRL offset inside a GPIO block
#define GPIOA_MODE_R        (*(volatile unsigned int *)(GPIOA_BASE + MODE_R_OFFSET))    // GPIOA mode register
#define GPIOA_OD_R          (*(volatile unsigned int *)(GPIOA_BASE + OD_R_OFFSET))      // GPIOA output data register
#define GPIOA_AFRL_R        (*(volatile unsigned int *)(GPIOA_BASE + AFRL_R_OFFSET))    // GPIOA alternate function low register
#define PIN5                (1U<<5)                                                     // bit mask for GPIOA pin 5
#define LED_PIN             PIN5                                                        // the user LED sits on PA5


/* ACTLR is a Cortex-M4 register: the M7's is a different one with different
 * bits, so this stays in the board package rather than in core_armv7m.h. Its
 * absence on the H7 is a porting.md entry, not an #ifdef. */
#define SCB_ACTLR           (*(volatile unsigned int *)(0xE000E008))                    // auxiliary control register
#define DISDEFWBUF          (1U<<1)                                                     // ACTLR bit 1: disable write buffer on Cortex-M4


#define SYSCLK_HZ           (16000000UL)                     // no clock init yet, so the core runs on the reset default HSI16
#define TICK_RATE_HZ        (1000UL)                         // 1 kHz tick makes the tick counter a millisecond counter


void board_init(void);                                       // system_init + led_init + uart_init, in that order

void system_init(void);                                      // enable the configurable fault exceptions and the divide-by-zero trap
void system_reset(void);                                     // warm reset via AIRCR.SYSRESETREQ; never returns

void led_init(void);                                         // clock GPIOA and drive PA5 as an output
void led_toggle(void);                                       // flip the LED state

/* Standalone 1 kHz time base, inherited from the fault analyzer. Sprint 3
 * replaces it: SysTick moves behind port_tick_config() and the handler becomes
 * the kernel's, so millis()/delay_ms() disappear along with the busy-wait. */
void sys_tick_init(void);                                    // program the reload, priority and interrupt, then start
uint32_t millis(void);                                       // milliseconds since sys_tick_init()
void delay_ms(uint32_t ms);                                  // busy-wait for the given number of ticks

#endif // BOARD_G474_H
