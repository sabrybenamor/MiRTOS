// ---- uart.c: LPUART1 console driver ----------------------------------------
#include <stdint.h>                                          
#include "board.h"                                       
#include "uart.h"                                           


#define LPUART1_OFFSET      (0x08000UL)                                                 // LPUART1 offset inside the APB1 bus
#define LPUART1_BASE        (APB1PERIPH_BASE + LPUART1_OFFSET)                          // LPUART1 block base address
#define CR1_R_OFFSET        (0x00UL)                                                    // CR1 offset inside LPUART1
#define BRR_R_OFFSET        (0x0CUL)                                                    // BRR offset inside LPUART1
#define SR_R_OFFSET         (0x1CUL)                                                    // ISR (status) offset inside LPUART1
#define ICR_R_OFFSET        (0x20UL)                                                    // ICR (clear flags) offset inside LPUART1
#define RDR_R_OFFSET        (0x24UL)                                                    // RDR offset inside LPUART1
#define TDR_R_OFFSET        (0x28UL)                                                    // TDR offset inside LPUART1
#define LPUART1_CR1_R       (*(volatile unsigned int *)(LPUART1_BASE + CR1_R_OFFSET))   // LPUART1 control register 1
#define LPUART1_BRR_R       (*(volatile unsigned int *)(LPUART1_BASE + BRR_R_OFFSET))   // LPUART1 baud rate register
#define LPUART1_SR_R        (*(volatile unsigned int *)(LPUART1_BASE + SR_R_OFFSET))    // LPUART1 status register
#define LPUART1_ICR_R       (*(volatile unsigned int *)(LPUART1_BASE + ICR_R_OFFSET))   // LPUART1 interrupt clear register
#define LPUART1_RDR_R       (*(volatile unsigned int *)(LPUART1_BASE + RDR_R_OFFSET))   // LPUART1 receive data register
#define LPUART1_TDR_R       (*(volatile unsigned int *)(LPUART1_BASE + TDR_R_OFFSET))   // LPUART1 transmit data register
#define TXE                 (LPUART1_SR_R & (1U << 7))                                  // status bit 7: transmit register empty
#define TC                  (LPUART1_SR_R & (1U << 6))                                  // status bit 6: transmission complete, shifter idle
#define RXNE                (LPUART1_SR_R & (1U << 5))                                  // status bit 5: receive register not empty
#define ORE                 (LPUART1_SR_R & (1U << 3))                                  // status bit 3: overrun, stalls RX until cleared


void uart_init(void)
{
    // Enable GPIOA and LPUART1 clocks
    RCC_AHB2EN_R |= GPIOAEN;                                                            // clock the GPIOA port
    RCC_APB1EN_R |= LPUART1EN;                                                          // clock the LPUART1 peripheral

    // PA2 as alternate function for LPUART1_TX
    GPIOA_MODE_R &= ~(1U<<4);                                                           // clear MODER bit 4
    GPIOA_MODE_R |=  (1U<<5);                                                           // set MODER bit 5
    // PA3 as alternate function for LPUART1_RX
    GPIOA_MODE_R &= ~(1U<<6);                                                           // clear MODER bit 6
    GPIOA_MODE_R |=  (1U<<7);                                                           // set MODER bit 7

    // Set alternate function for PA2 and PA3 to AF12 (LPUART1)
    GPIOA_AFRL_R |=  (0xCU<<8);                                                         // Set AF12 for PA2
    GPIOA_AFRL_R |=  (0xCU<<12);                                                        // Set AF12 for PA3

    // Configure LPUART1
    LPUART1_BRR_R = 0x8AE4;                                                             // 15625 baud rate for 16 MHz clock
    LPUART1_CR1_R |= (1U<<0);                                                           // Enable LPUART1  UE
    LPUART1_CR1_R |= (1U<<2);                                                           // Enable receiver  RE
    LPUART1_CR1_R |= (1U<<3);                                                           // Enable transmitter  TE
}


char getchar_lp(void)
{
    while (!(RXNE)) {                                                                   // wait for a byte
        if (ORE) {                                                                      // overrun latches and blocks all further RX
            LPUART1_ICR_R = (1U << 3);                                                  // clear it or the console dies silently
        }
    }
    return (char)LPUART1_RDR_R;                                                         // reading RDR clears RXNE
}


void putchar_lp(char c)
{
    while (!(TXE)) { }                                                                  // wait until the transmit register is empty
    LPUART1_TDR_R = c;                                                                  // hand the byte to the transmitter
}


void uart_puts(const char *s)
{
    while (*s) {                                                                        // walk until the null terminator
        putchar_lp(*s++);                                                               // send one byte, advance
    }
}


void uart_flush(void)
{
    while (!(TC)) { }                                                                   // TXE only means the holding register is free;
}                                                                                       // TC means the last bit has left the pin


void print_hex32(uint32_t val)
{
    const char hex_digits[] = "0123456789ABCDEF";
    uart_puts("0x");
    for (int i = 7; i >= 0; i--) {                                                      // 8 nibbles, most significant first
        putchar_lp(hex_digits[(val >> (i * 4)) & 0xFU]);
    }
}
